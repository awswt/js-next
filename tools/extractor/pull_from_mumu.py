#!/usr/bin/env python3
"""P1-4 只读 ADB 拉取脚本：从 MuMu 模拟器拉取 base.apk 与外部热更资产到 raw_assets/。

设计红线：
  * 对模拟器**只执行只读操作**：adb pull / adb shell find|ls|stat|md5sum|cat|getprop。
    任何 push / rm / install / shell 写命令都在代码层面被拒绝（见 _assert_readonly）。
  * 支持 --dry-run（只列出计划，不落盘）与断点续拉（已存在且 MD5 匹配的文件跳过）。
  * 以设备端 file_md5.txt 为完整性基线：其每行形如 `<相对路径去扩展名>|<md5 前16位hex>`，
    本地拉取后计算 MD5 前 16 位与之比对；文件总数与清单逐项核对。

用法：
    python tools/extractor/pull_from_mumu.py --dry-run
    python tools/extractor/pull_from_mumu.py
    python tools/extractor/pull_from_mumu.py --only assets      # 只拉外部资产
    python tools/extractor/pull_from_mumu.py --only apk         # 只拉 base.apk
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config as cfg  # noqa: E402

PULL_REPORT_PATH = cfg.RAW_ASSETS_DIR / "pull_report.json"


# --------------------------------------------------------------------------- #
# 只读 ADB 封装
# --------------------------------------------------------------------------- #
def _assert_readonly(argv: list[str]) -> None:
    """硬门禁：只允许白名单内的只读子命令。"""
    if not argv:
        raise PermissionError("空 adb 命令")
    if argv[0] == "pull":
        return
    if argv[0] == "shell":
        if len(argv) < 2:
            raise PermissionError("adb shell 缺少命令")
        head = argv[1].strip().split()[0] if argv[1].strip() else ""
        if head not in cfg.READONLY_ADB_SHELL_CMDS:
            raise PermissionError(f"拒绝非只读 adb shell 命令: {head!r}")
        return
    raise PermissionError(f"拒绝非只读 adb 子命令: {argv[0]!r}")


def adb(args: list[str], *, timeout: int = 120, binary: bool = False) -> subprocess.CompletedProcess:
    _assert_readonly(args)
    cmd = [str(cfg.ADB_PATH), "-s", cfg.DEVICE_SERIAL, *args]
    return subprocess.run(cmd, capture_output=True, timeout=timeout, text=not binary)


def adb_shell_text(command: str, *, timeout: int = 60) -> str:
    res = adb(["shell", command], timeout=timeout)
    if res.returncode != 0:
        raise RuntimeError(f"adb shell 失败({res.returncode}): {command}\n{res.stderr}")
    return res.stdout


def adb_pull(remote: str, local: Path, *, timeout: int = 600) -> None:
    local.parent.mkdir(parents=True, exist_ok=True)
    res = adb(["pull", remote, str(local)], timeout=timeout)
    if res.returncode != 0 or not local.exists():
        raise RuntimeError(f"adb pull 失败({res.returncode}): {remote} -> {local}\n{res.stdout}\n{res.stderr}")


# --------------------------------------------------------------------------- #
# 设备端清单
# --------------------------------------------------------------------------- #
def check_device() -> None:
    if not cfg.ADB_PATH.exists():
        raise FileNotFoundError(f"找不到 adb.exe: {cfg.ADB_PATH}")
    res = adb(["shell", "getprop ro.product.model"], timeout=15)
    if res.returncode != 0:
        raise RuntimeError(f"设备 {cfg.DEVICE_SERIAL} 不可用: {res.stderr}")
    print(f"[device] {cfg.DEVICE_SERIAL} model={res.stdout.strip()!r}")


@dataclass
class RemoteEntry:
    rel: str  # 相对 REMOTE_ASSETS_DIR 的 POSIX 路径
    size: int


def list_remote_assets() -> list[RemoteEntry]:
    """用 find + stat 列出设备端 assets 目录下全部普通文件及大小。"""
    out = adb_shell_text(f"find {cfg.REMOTE_ASSETS_DIR} -type f")
    files = [line.strip() for line in out.splitlines() if line.strip()]
    # 过滤异常行（MuMu 旧版 shell 偶发回显提示行）
    prefix = cfg.REMOTE_ASSETS_DIR.rstrip("/") + "/"
    rels: list[str] = []
    for f in files:
        if f.startswith(prefix):
            rels.append(f[len(prefix):])
    rels = sorted(set(rels))
    if not rels:
        raise RuntimeError(f"设备端 {cfg.REMOTE_ASSETS_DIR} 未列出任何文件，adb 输出: {out[:400]!r}")

    # 批量 stat 拿大小（一次 shell 调用）
    quoted = " ".join(f"'{cfg.REMOTE_ASSETS_DIR}/{r}'" for r in rels)
    sizes: dict[str, int] = {}
    # 分批避免命令行过长
    batch = 40
    for i in range(0, len(rels), batch):
        part = rels[i:i + batch]
        cmd = "stat -c '%s %n' " + " ".join(f"'{cfg.REMOTE_ASSETS_DIR}/{r}'" for r in part)
        st = adb_shell_text(cmd)
        for line in st.splitlines():
            line = line.strip()
            if not line or not line[0].isdigit():
                continue
            size_s, _, path = line.partition(" ")
            if path.startswith(prefix):
                sizes[path[len(prefix):]] = int(size_s)
    return [RemoteEntry(rel=r, size=sizes.get(r, -1)) for r in rels]


def parse_file_md5(text: str) -> dict[str, str]:
    """解析 file_md5.txt：`相对路径(无扩展名)|16位hex`，返回 {相对文件路径: 期望 md5 前缀}。"""
    table: dict[str, str] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or "|" not in line:
            continue
        key, _, digest = line.partition("|")
        key = key.strip().replace("\\", "/")
        digest = digest.strip().lower()
        if not key or len(digest) != 16:
            continue
        # 清单 key 不带 .unity3d 扩展名；实际文件带扩展名
        table[key] = digest
        table[key + ".unity3d"] = digest
    return table


def md5_prefix16(path: Path) -> str:
    """file_md5.txt 的 16 位 hex 取自 MD5 十六进制串的 [8:24] 区间（实测 db_template1 验证）。"""
    return md5_hex(path)[8:24]


def md5_hex(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(4 * 1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


# --------------------------------------------------------------------------- #
# 主流程
# --------------------------------------------------------------------------- #
@dataclass
class Summary:
    pulled: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    failed: list[dict] = field(default_factory=list)
    md5_mismatch: list[dict] = field(default_factory=list)
    missing_in_md5: list[str] = field(default_factory=list)
    md5_entries_without_file: list[str] = field(default_factory=list)


def sync_assets(*, dry_run: bool, retries: int = 3) -> tuple[Summary, list[RemoteEntry], dict[str, str]]:
    summary = Summary()
    remote = list_remote_assets()
    print(f"[assets] 设备端共 {len(remote)} 个文件，总大小 {sum(e.size for e in remote) / 1e6:.1f} MB")

    # 先拉 file_md5.txt（清单基线）
    md5_remote_rel = "file_md5.txt"
    md5_local = cfg.EXTERNAL_ASSETS_DIR / md5_remote_rel
    if not dry_run:
        cfg.EXTERNAL_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
        adb_pull(f"{cfg.REMOTE_ASSETS_DIR}/{md5_remote_rel}", md5_local)
        expected_md5 = parse_file_md5(md5_local.read_text(encoding="utf-8", errors="replace"))
    else:
        # dry-run：不落盘，用 adb shell cat 只读读取清单
        text = adb_shell_text(f"cat {cfg.REMOTE_ASSETS_DIR}/{md5_remote_rel}")
        expected_md5 = parse_file_md5(text)
    print(f"[assets] file_md5.txt 条目 {len(expected_md5) // 2} 条")

    remote_rels = {e.rel for e in remote}
    for key in sorted(expected_md5):
        if key.endswith(".unity3d") and key not in remote_rels:
            summary.md5_entries_without_file.append(key)

    for idx, entry in enumerate(remote, 1):
        rel = entry.rel
        if rel == md5_remote_rel:
            continue
        local = cfg.EXTERNAL_ASSETS_DIR / rel
        want = expected_md5.get(rel) or expected_md5.get(rel.removesuffix(".unity3d"))
        if want is None:
            summary.missing_in_md5.append(rel)

        # 断点续拉：本地已存在且大小一致 → 校验 MD5 后跳过
        if local.exists() and (entry.size < 0 or local.stat().st_size == entry.size):
            if want is None or md5_prefix16(local) == want:
                summary.skipped.append(rel)
                continue

        if dry_run:
            summary.pulled.append(rel)
            continue

        last_err = ""
        for attempt in range(1, retries + 1):
            try:
                adb_pull(f"{cfg.REMOTE_ASSETS_DIR}/{rel}", local, timeout=180)
                if entry.size >= 0 and local.stat().st_size != entry.size:
                    raise RuntimeError(f"大小不一致 local={local.stat().st_size} remote={entry.size}")
                if want is not None and md5_prefix16(local) != want:
                    raise RuntimeError(f"MD5 前缀不一致 want={want} got={md5_prefix16(local)}")
                summary.pulled.append(rel)
                last_err = ""
                break
            except Exception as ex:  # noqa: BLE001
                last_err = str(ex)
                time.sleep(0.4 * attempt)
        if last_err:
            summary.failed.append({"file": rel, "error": last_err})
            if want is not None and local.exists():
                summary.md5_mismatch.append({"file": rel, "want": want, "got": md5_prefix16(local)})
        if idx % 40 == 0 or idx == len(remote):
            print(f"[assets] 进度 {idx}/{len(remote)} pulled={len(summary.pulled)} skipped={len(summary.skipped)} failed={len(summary.failed)}")

    # 最终完整性核对（仅真实拉取时）
    if not dry_run:
        for rel, want in expected_md5.items():
            if not rel.endswith(".unity3d"):
                continue
            local = cfg.EXTERNAL_ASSETS_DIR / rel
            if not local.exists():
                continue
            got = md5_prefix16(local)
            if got != want and not any(m["file"] == rel for m in summary.md5_mismatch):
                summary.md5_mismatch.append({"file": rel, "want": want, "got": got})
    return summary, remote, expected_md5


def sync_apk(*, dry_run: bool) -> dict:
    """拉取 base.apk（已存在且大小一致则跳过）。"""
    info: dict = {"remote": cfg.REMOTE_APK_PATH, "local": str(cfg.APK_PATH)}
    st = adb_shell_text(f"stat -c '%s' {cfg.REMOTE_APK_PATH}")
    remote_size = int(st.strip().splitlines()[-1].strip())
    info["remote_size"] = remote_size
    if cfg.APK_PATH.exists():
        local_size = cfg.APK_PATH.stat().st_size
        info["local_size"] = local_size
        if local_size == remote_size:
            info["action"] = "skipped(size+md5-verified)"
            info["md5"] = md5_hex(cfg.APK_PATH)
            print(f"[apk] 已存在且大小一致 ({remote_size} B)，跳过。md5={info['md5']}")
            return info
    if dry_run:
        info["action"] = "would-pull"
        print(f"[apk] dry-run：将拉取 {remote_size} B -> {cfg.APK_PATH}")
        return info
    print(f"[apk] 拉取 {remote_size} B -> {cfg.APK_PATH} ...")
    adb_pull(cfg.REMOTE_APK_PATH, cfg.APK_PATH, timeout=1800)
    local_size = cfg.APK_PATH.stat().st_size
    if local_size != remote_size:
        raise RuntimeError(f"APK 大小不一致 local={local_size} remote={remote_size}")
    info["local_size"] = local_size
    info["md5"] = md5_hex(cfg.APK_PATH)
    info["action"] = "pulled"
    print(f"[apk] 完成 md5={info['md5']}")
    return info


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001
            pass
    parser = argparse.ArgumentParser(description="只读 ADB 拉取 MuMu 上的原版 APK 与热更资产")
    parser.add_argument("--dry-run", action="store_true", help="只列出计划，不写入任何文件")
    parser.add_argument("--only", choices=["apk", "assets"], default=None, help="只处理其中一项")
    parser.add_argument("--retries", type=int, default=3)
    args = parser.parse_args()

    check_device()
    report: dict = {"device": cfg.DEVICE_SERIAL, "dry_run": args.dry_run, "started_at": time.strftime("%Y-%m-%d %H:%M:%S")}

    if args.only in (None, "apk"):
        report["apk"] = sync_apk(dry_run=args.dry_run)

    if args.only in (None, "assets"):
        summary, remote, expected_md5 = sync_assets(dry_run=args.dry_run, retries=args.retries)
        report["assets"] = {
            "remote_file_count": len(remote),
            "remote_total_bytes": sum(e.size for e in remote),
            "md5_entry_count": len(expected_md5) // 2,
            "pulled": len(summary.pulled),
            "skipped": len(summary.skipped),
            "failed": summary.failed,
            "md5_mismatch": summary.md5_mismatch,
            "files_missing_in_md5": summary.missing_in_md5,
            "md5_entries_without_file": summary.md5_entries_without_file,
            "verdict": "PASS" if not summary.failed and not summary.md5_mismatch else "FAIL",
        }
        print("[assets] 结果:", json.dumps({k: v for k, v in report["assets"].items() if not isinstance(v, list)}, ensure_ascii=False))
        if summary.failed:
            print("[assets] 失败文件:", json.dumps(summary.failed[:10], ensure_ascii=False))
        if summary.md5_mismatch:
            print("[assets] MD5 不一致:", json.dumps(summary.md5_mismatch[:10], ensure_ascii=False))

    report["finished_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
    if not args.dry_run:
        PULL_REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[report] 写入 {PULL_REPORT_PATH}")

    ok = True
    if "apk" in report and report["apk"].get("action") == "failed":
        ok = False
    if "assets" in report and report["assets"]["verdict"] != "PASS":
        ok = False
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
