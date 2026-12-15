"""tools/extractor 公共配置与路径解析。

所有路径均相对项目根目录（E:\\google\\workspace\\js，即 js-next 的上一级）解析，
规划文档与 raw_assets/ 物理隔离在父目录，源码与提取脚本在 js-next/ 内。
"""
from __future__ import annotations

import os
from pathlib import Path

# tools/extractor/config.py -> js-next = parents[2]，项目根 = parents[3]（extractor -> tools -> js-next -> js）
REPO_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = Path(__file__).resolve().parents[3]

# ---------------- MuMu 模拟器 / ADB（只读拉取用） ----------------
ADB_PATH = Path(
    os.environ.get(
        "JS_ADB_PATH",
        r"E:\Program Files\Netease\MuMu\nx_device\12.0\shell\adb.exe",
    )
)
DEVICE_SERIAL = os.environ.get("JS_DEVICE_SERIAL", "127.0.0.1:16448")
APP_PACKAGE = "com.gmarksoft.JiangShen"
REMOTE_ASSETS_DIR = f"/sdcard/Android/data/{APP_PACKAGE}/files/assets"
REMOTE_APK_PATH = f"/data/app/~~51t83jUlGsj64fUfI7wQIw==/{APP_PACKAGE}-SC6Q98oofrgW5rB3SnVWOg==/base.apk"

# ---------------- 本地原始资产目录（Git 忽略） ----------------
RAW_ASSETS_DIR = PROJECT_ROOT / "raw_assets"
APK_DIR = RAW_ASSETS_DIR / "apk"
APK_PATH = APK_DIR / "base.apk"
APK_UNPACKED_DIR = RAW_ASSETS_DIR / "apk_unpacked"
EXTERNAL_ASSETS_DIR = RAW_ASSETS_DIR / "external_assets"
PROBE_REPORT_PATH = RAW_ASSETS_DIR / "probe_report.json"
EXTRACTED_TABLES_DIR = REPO_ROOT / "data" / "tables" / "extracted"
CLIENT_PUBLIC_ASSETS_DIR = REPO_ROOT / "apps" / "client" / "public" / "assets"

# ---------------- 核心配置表 Bundle ----------------
TEMPLATE_BUNDLES = [
    "db_template1.unity3d",
    "db_template2.unity3d",
    "db_template3.unity3d",
]

# ---------------- 探测关注的高价值资产（相对 external_assets） ----------------
PROBE_INTEREST = {
    "db_templates": ["db_template1.unity3d", "db_template2.unity3d", "db_template3.unity3d"],
    "capital": "capital0",
    "char_model": "char_model",
    "ui": ["ui_main.unity3d", "ui_equipment.unity3d", "ui_godlist.unity3d", "ui_maze.unity3d"],
}

# ---------------- 只读 ADB 白名单 ----------------
# pull_from_mumu.py 只允许调用以下只读子命令，任何写/删/安装操作一律拒绝。
READONLY_ADB_SHELL_CMDS = ("ls", "find", "stat", "md5sum", "cat", "getprop")
