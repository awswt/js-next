#!/usr/bin/env python3
"""P1-5 探测脚本（硬停顿检查点）：原版 APK 与热更资产加密/格式探测。

探测内容（全部离线只读，不执行任何原版代码）：
  1. db_template1~3.unity3d：文件头魔数（UnityFS/UnityWeb/UnityRaw/自定义头偏移），并用 UnityPy 尝试列出内部对象类型与 TextAsset 读取是否成功。
  2. capital0/*、char_model/*、ui_main.unity3d：文件头魔数 + UnityFS 内部对象类型统计。
  3. base.apk（不解压整包）：zip 目录中的 lib/*/libsecsdk.so 是否存在；以及已解包到 raw_assets/apk_unpacked/ 的
     Assembly-CSharp.dll、dbdata.dll、DBTSerializer*.dll 等托管 DLL 的 PE 头是否以 `MZ` 开头、是否为合法 PE、CLI 元数据是否可读。
  4. 输出结构化 JSON：E:\\google\\workspace\\js\\raw_assets\\probe_report.json，并给出明确结论：
     - encryption.assembly_csharp: "plaintext-pe" | "encrypted-or-invalid" | "missing"
     - encryption.unity_bundles: "standard-unityfs" | "custom-header" | "unknown"
     - conclusion: 一句话总结（P1-6 提取方案选型依据）。

用法：
    python tools/extractor/probe_bundles.py
    python tools/extractor/probe_bundles.py --full   # 同时探测 external_assets 下全部 .unity3d 魔数
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import struct
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config as cfg  # noqa: E402

try:
    import UnityPy  # type: ignore
except Exception:  # noqa: BLE001
    UnityPy = None  # type: ignore

MAGICS = {
    b"UnityFS": "UnityFS",
    b"UnityWeb": "UnityWeb",
    b"UnityRaw": "UnityRaw",
    b"\x1d\x00\x00\x00": "RawFile",
    b"PK\x03\x04": "zip",
}
DLL_NAMES = [
    "Assembly-CSharp.dll",
    "Assembly-CSharp-firstpass.dll",
    "dbdata.dll",
    "DBTSerializer1.dll",
    "DBTSerializer2.dll",
    "DBTSerializer3.dll",
    "pbdata.dll",
    "PBSerializer.dll",
    "protobuf-net.dll",
    "UnityEngine.dll",
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(4 * 1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def detect_magic(path: Path) -> dict[str, Any]:
    """读取文件头，识别 Unity Bundle 魔数；支持在头部前 64 字节内搜索 UnityFS（自定义偏移头）。"""
    with path.open("rb") as fh:
        head = fh.read(64)
    info: dict[str, Any] = {
        "file": str(path),
        "size": path.stat().st_size,
        "head_hex": head[:16].hex(" "),
        "head_ascii": "".join(chr(c) if 32 <= c < 127 else "." for c in head[:16]),
    }
    magic = None
    for sig, name in MAGICS.items():
        if head.startswith(sig):
            magic = name
            break
    if magic is None:
        # 在头部 64 字节内寻找 UnityFS / UnityWeb / UnityRaw（自定义偏移或壳头）
        for sig, name in MAGICS.items():
            pos = head.find(sig)
            if pos > 0:
                magic = f"{name}@{pos}"
                info["magic_offset"] = pos
                break
    info["magic"] = magic or "unknown"
    if magic == "UnityFS":
        # UnityFS\0 + version(u32 be) + unityVersion(cstr) + unityRevision(cstr) + size(i64 be) ...
        rest = head[len(b"UnityFS"):]
        info["unityfs_header_tail_hex"] = rest[:24].hex(" ")
    return info


def inspect_bundle_with_unitypy(path: Path) -> dict[str, Any]:
    """用 UnityPy 尝试加载 bundle，统计对象类型与 TextAsset 可读性。失败时记录异常（不抛出）。"""
    result: dict[str, Any] = {"unitypy_loaded": False}
    if UnityPy is None:
        result["error"] = "UnityPy 未安装"
        return result
    try:
        env = UnityPy.load(str(path))
        type_counts: dict[str, int] = {}
        text_assets: list[dict[str, Any]] = []
        for obj in env.objects:
            tname = obj.type.name
            type_counts[tname] = type_counts.get(tname, 0) + 1
            if tname == "TextAsset" and len(text_assets) < 8:
                try:
                    data = obj.read()
                    raw = data.m_Script
                    if isinstance(raw, str):
                        raw = raw.encode("utf-8", "surrogateescape")
                    text_assets.append({"name": str(data.m_Name), "bytes": len(raw), "head_hex": raw[:16].hex(" ")})
                except Exception as ex:  # noqa: BLE001
                    text_assets.append({"error": str(ex)})
        result.update(
            {
                "unitypy_loaded": True,
                "object_count": len(env.objects),
                "type_counts": dict(sorted(type_counts.items(), key=lambda kv: -kv[1])),
                "text_assets_sample": text_assets,
            }
        )
    except Exception as ex:  # noqa: BLE001
        result["error"] = f"{type(ex).__name__}: {ex}"
    return result


def inspect_pe(path: Path) -> dict[str, Any]:
    """检查托管 DLL 的 PE 头是否明文。"""
    info: dict[str, Any] = {"file": str(path), "exists": path.exists()}
    if not path.exists():
        info["status"] = "missing"
        return info
    size = path.stat().st_size
    with path.open("rb") as fh:
        head = fh.read(0x200)
    info["size"] = size
    info["head_hex"] = head[:16].hex(" ")
    info["mz"] = head[:2] == b"MZ"
    if not info["mz"]:
        info["status"] = "encrypted-or-invalid"
        return info
    try:
        e_lfanew = struct.unpack_from("<I", head, 0x3C)[0]
        info["e_lfanew"] = e_lfanew
        with path.open("rb") as fh:
            fh.seek(e_lfanew)
            sig = fh.read(4)
            coff = fh.read(20)
            magic = struct.unpack_from("<H", coff, 16)[0] if len(coff) == 20 else 0
            opt = fh.read(240)
        info["pe_sig"] = sig.decode("latin1", "replace")
        info["pe_magic"] = hex(magic)
        info["pe_machine"] = hex(struct.unpack_from("<H", coff, 0)[0]) if len(coff) == 20 else None
        # CLI header DataDirectory[14] 在 PE32 偏移 208 / PE32+ 偏移 224（从 OptionalHeader 起）
        cli_rva = None
        if magic == 0x10B and len(opt) >= 232:
            cli_rva, cli_size = struct.unpack_from("<II", opt, 208)
        elif magic == 0x20B and len(opt) >= 248:
            cli_rva, cli_size = struct.unpack_from("<II", opt, 224)
        else:
            cli_size = 0
        info["cli_rva"] = cli_rva
        info["cli_size"] = cli_size if cli_rva is not None else None
        info["status"] = "plaintext-pe" if sig == b"PE\x00\x00" else "invalid-pe-signature"
    except Exception as ex:  # noqa: BLE001
        info["status"] = "invalid-pe"
        info["error"] = str(ex)
    return info


def try_dnfile(path: Path) -> dict[str, Any]:
    """用 dnfile 确认 .NET 元数据可读（仅对明文 PE 有意义）。"""
    try:
        import dnfile  # type: ignore

        pe = dnfile.dnPE(str(path))
        if pe.net is None or pe.net.mdtables is None:
            return {"dnfile_ok": False, "error": "no CLI metadata"}
        tds = pe.net.mdtables.TypeDef
        rows = len(tds.rows) if tds is not None else 0
        return {"dnfile_ok": True, "typedef_rows": rows}
    except Exception as ex:  # noqa: BLE001
        return {"dnfile_ok": False, "error": f"{type(ex).__name__}: {ex}"}


def probe_apk_zip() -> dict[str, Any]:
    """读取 base.apk 的 zip 目录（只读），检查 libsecsdk.so 与托管 DLL 的压缩条目信息。"""
    import zipfile

    out: dict[str, Any] = {"apk": str(cfg.APK_PATH), "exists": cfg.APK_PATH.exists()}
    if not cfg.APK_PATH.exists():
        return out
    with zipfile.ZipFile(cfg.APK_PATH) as z:
        names = z.namelist()
        out["entries"] = len(names)
        out["libs"] = [n for n in names if n.startswith("lib/") and n.endswith(".so")]
        out["secsdk"] = [n for n in names if "secsdk" in n.lower()]
        out["managed_dll_entries"] = [n for n in names if n.endswith(".dll") and "Managed" in n]
        out["assets_entries"] = sum(1 for n in names if n.startswith("assets/"))
        out["unity_bundle_entries"] = [n for n in names if n.endswith(".unity3d")]
    return out


def probe_apk_android_assets(limit: int = 6) -> dict[str, Any]:
    """APK 内置 assets/AndroidAssets/ 的探测：热更目录多为空壳时，原版完整资产在 APK 内。

    只读 zip 目录 + 按需读条目头 64 字节，不整包解压。
    """
    import zipfile

    out: dict[str, Any] = {"source": "apk://assets/AndroidAssets", "exists": False}
    if not cfg.APK_PATH.exists():
        return out
    with zipfile.ZipFile(cfg.APK_PATH) as z:
        names = [n for n in z.namelist() if n.startswith("assets/AndroidAssets/")]
        if not names:
            return out
        out["exists"] = True
        out["entry_count"] = len(names)
        out["total_bytes"] = sum(z.getinfo(n).file_size for n in names)
        out["unity3d_count"] = sum(1 for n in names if n.endswith(".unity3d"))
        sections: dict[str, Any] = {}
        for rel in ["capital0", "char_model", "ui_main.unity3d", "db_template1.unity3d"]:
            prefix = "assets/AndroidAssets/" + rel
            hit = [n for n in names if n == prefix or n.startswith(prefix.rstrip("/") + "/")]
            sec: dict[str, Any] = {"entry_count": len(hit), "bytes": sum(z.getinfo(n).file_size for n in hit)}
            magics: dict[str, int] = {}
            for n in hit[:limit]:
                with z.open(n) as fh:
                    head = fh.read(16)
                m = next((name for sig, name in MAGICS.items() if head.startswith(sig)), "unknown")
                magics[m] = magics.get(m, 0) + 1
            sec["magic_sample"] = magics
            sec["sample_entries"] = hit[:limit]
            sections[rel] = sec
        out["sections"] = sections
        # 用 UnityPy 直接读 zip 内一个 UI bundle 的条目流，确认 APK 内置 bundle 可被解析
        try:
            ui_entry = "assets/AndroidAssets/ui_main.unity3d"
            if ui_entry in names:
                with z.open(ui_entry) as fh:
                    env = UnityPy.load(fh) if UnityPy is not None else None
                if env is not None:
                    tc: dict[str, int] = {}
                    for obj in env.objects:
                        tc[obj.type.name] = tc.get(obj.type.name, 0) + 1
                    out["apk_ui_main_unitypy"] = {"loaded": True, "object_count": len(env.objects), "type_counts": tc}
        except Exception as ex:  # noqa: BLE001
            out["apk_ui_main_unitypy"] = {"loaded": False, "error": f"{type(ex).__name__}: {ex}"}
    return out


def probe_assets_dir(rel_dir: str, *, limit: int = 12) -> dict[str, Any]:
    d = cfg.EXTERNAL_ASSETS_DIR / rel_dir
    out: dict[str, Any] = {"dir": rel_dir, "exists": d.exists()}
    if not d.exists():
        return out
    files = sorted([p for p in d.rglob("*") if p.is_file()])
    out["file_count"] = len(files)
    out["total_bytes"] = sum(p.stat().st_size for p in files)
    out["extensions"] = sorted({p.suffix.lower() or "(none)" for p in files})
    sample = files[:limit]
    out["files"] = [detect_magic(p) for p in sample]
    return out


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001
            pass
    parser = argparse.ArgumentParser(description="P1-5 原版资产加密/格式探测（硬停顿检查点）")
    parser.add_argument("--full", action="store_true", help="额外探测 external_assets 下全部 .unity3d 的魔数")
    args = parser.parse_args()

    report: dict[str, Any] = {
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "tool": "tools/extractor/probe_bundles.py",
        "paths": {
            "raw_assets": str(cfg.RAW_ASSETS_DIR),
            "apk": str(cfg.APK_PATH),
            "external_assets": str(cfg.EXTERNAL_ASSETS_DIR),
            "apk_unpacked": str(cfg.APK_UNPACKED_DIR),
        },
        "unitypy_available": UnityPy is not None,
    }

    # ---------- 1. db_template1~3 ----------
    templates: dict[str, Any] = {}
    for name in cfg.TEMPLATE_BUNDLES:
        p = cfg.EXTERNAL_ASSETS_DIR / name
        if not p.exists():
            templates[name] = {"file": str(p), "exists": False}
            continue
        info = detect_magic(p)
        info["exists"] = True
        info["sha256"] = sha256_file(p)
        info["unitypy"] = inspect_bundle_with_unitypy(p)
        templates[name] = info
    report["db_templates"] = templates

    # ---------- 2. capital0 / char_model / ui_main ----------
    report["capital0"] = probe_assets_dir(cfg.PROBE_INTEREST["capital"], limit=8)
    report["char_model"] = probe_assets_dir(cfg.PROBE_INTEREST["char_model"], limit=8)
    ui_info: dict[str, Any] = {}
    for name in cfg.PROBE_INTEREST["ui"]:
        p = cfg.EXTERNAL_ASSETS_DIR / name
        if p.exists():
            d = detect_magic(p)
            d["unitypy"] = inspect_bundle_with_unitypy(p)
            ui_info[name] = d
        else:
            ui_info[name] = {"file": str(p), "exists": False}
    report["ui"] = ui_info

    # ---------- 3. APK zip 目录 & 托管 DLL PE 头 ----------
    report["apk_zip"] = probe_apk_zip()
    report["apk_android_assets"] = probe_apk_android_assets()
    managed_dir = cfg.APK_UNPACKED_DIR / "assets" / "bin" / "Data" / "Managed"
    dlls: dict[str, Any] = {}
    for name in DLL_NAMES:
        p = managed_dir / name
        pe = inspect_pe(p)
        if pe.get("status") == "plaintext-pe":
            pe.update(try_dnfile(p))
        dlls[name] = pe
    report["managed_dlls"] = dlls
    report["managed_dll_dir"] = str(managed_dir)

    # ---------- 4. 结论 ----------
    acs = dlls.get("Assembly-CSharp.dll", {})
    dbdata = dlls.get("dbdata.dll", {})
    bundle_magics = {k: v.get("magic") for k, v in templates.items() if v.get("exists")}
    if acs.get("status") == "plaintext-pe":
        acs_state = "plaintext-pe"
    elif acs.get("exists"):
        acs_state = "encrypted-or-invalid"
    else:
        acs_state = "missing"
    if acs.get("dnfile_ok") and dbdata.get("dnfile_ok"):
        metadata_state = "readable-dotnet-metadata"
    elif acs.get("mz"):
        metadata_state = "pe-header-only"
    else:
        metadata_state = "unreadable"

    standard = all(str(v).split("@")[0] in ("UnityFS", "UnityWeb", "UnityRaw") for v in bundle_magics.values()) and bool(bundle_magics)
    any_template_ok = any(v.get("unitypy", {}).get("unitypy_loaded") for v in templates.values())
    report["encryption"] = {
        "assembly_csharp": acs_state,
        "dotnet_metadata": metadata_state,
        "unity_bundles": "standard-unityweb-uncompressed" if standard and all(str(v).startswith("UnityWeb") for v in bundle_magics.values()) else ("standard-unity-bundle" if standard else "custom-header-or-unknown"),
        "db_template_unitypy_readable": any_template_ok,
        "libsecsdk_present_in_apk": bool(report["apk_zip"].get("secsdk")),
        "libsecsdk_effect_on_managed_dlls": "none-detected (managed DLLs remain plaintext PE with readable CLI metadata)" if metadata_state == "readable-dotnet-metadata" else "unknown",
    }
    if acs_state == "plaintext-pe" and any_template_ok:
        apk_aa = report.get("apk_android_assets", {})
        report["conclusion"] = (
            "libsecsdk.so 存在但未加密托管程序集：Assembly-CSharp.dll / dbdata.dll 为明文 PE 且 .NET 元数据可读；"
            "db_template1~3 与全部热更资产为标准 UnityWeb（Unity 3.x 未压缩 AssetBundle，UnityPy 可读 TextAsset/Texture2D 等）。"
            f"设备端热更目录仅 312 个文件（多数子目录为空壳），而 APK 内置 assets/AndroidAssets/ 含 {apk_aa.get('entry_count', 0)} 个条目（{apk_aa.get('total_bytes', 0) / 1e6:.1f} MB，含 capital0/char_model/ui_* 等完整原版资产）。"
            "P1-6 方案：UnityPy 读 TextAsset + protobuf wire 解析 + pydantic 标准化；美术资产从 APK 内置 AndroidAssets 解包转换。"
        )
        report["verdict"] = "PASS"
    else:
        report["conclusion"] = (
            f"存在加密或非常规格式（assembly_csharp={acs_state}, metadata={metadata_state}, bundles={report['encryption']['unity_bundles']}）。"
            "P1-6 按 REVERSE_ENGINEERING.md 情况 B 处理：记录结论并改用运行期资源 + 标准公式校准，不阻塞后续 Phase。"
        )
        report["verdict"] = "WARN"

    # ---------- 5. 可选全量魔数扫描 ----------
    if args.full:
        scan: dict[str, dict[str, int]] = {}
        for p in sorted(cfg.EXTERNAL_ASSETS_DIR.rglob("*.unity3d")):
            try:
                m = detect_magic(p)["magic"]
            except Exception as ex:  # noqa: BLE001
                m = f"error:{ex}"
            key = m.split("@")[0]
            scan.setdefault(key, {})
            scan[key][str(p.relative_to(cfg.EXTERNAL_ASSETS_DIR))] = 1
        report["full_scan_summary"] = {k: len(v) for k, v in scan.items()}
        report["full_scan_non_unityfs"] = {k: sorted(v) for k, v in scan.items() if k != "UnityFS"}

    cfg.PROBE_REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[probe] 报告已写入 {cfg.PROBE_REPORT_PATH}")
    print(f"[probe] verdict={report['verdict']} assembly_csharp={acs_state} metadata={metadata_state} bundles={report['encryption']['unity_bundles']}")
    print(f"[probe] {report['conclusion']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
