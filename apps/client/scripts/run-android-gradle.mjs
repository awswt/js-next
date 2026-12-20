#!/usr/bin/env node
// Android Gradle 启动器：优先选择可用的非 GraalVM JDK，避免其 jlink 无法生成 Android jdkImage。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TASKS = new Set(['assembleDebug', 'assembleRelease']);
const task = process.argv[2] || 'assembleDebug';
if (!TASKS.has(task)) {
  console.error(`[android-apk] 不支持的 Gradle 任务：${task}`);
  process.exit(2);
}

const isWindows = process.platform === 'win32';
const clientRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const androidDir = join(clientRoot, 'android');
const gradlew = join(androidDir, isWindows ? 'gradlew.bat' : 'gradlew');

function describeJdk(dir) {
  if (!dir) return null;
  const abs = resolve(dir);
  const bin = (name) => join(abs, 'bin', isWindows ? `${name}.exe` : name);
  if (!existsSync(bin('java')) || !existsSync(bin('jlink'))) return null;
  if (isWindows && !existsSync(bin('javac'))) return null;
  let vendor = '';
  try {
    const release = readFileSync(join(abs, 'release'), 'utf8');
    vendor = /^JAVA_VERSION="([^"]+)"/m.exec(release)?.[1] || '';
    vendor += ` ${/^IMPLEMENTOR="([^"]+)"/m.exec(release)?.[1] || ''}`;
  } catch {
    // release 文件缺失时仍保留 java/jlink 存在性检查，并依据路径名判断。
  }
  return { dir: abs, label: vendor.trim(), graal: /graal/i.test(vendor) || /graal/i.test(abs) };
}

function discoverJdks() {
  const homes = [];
  if (process.env.JAVA_HOME) homes.push(process.env.JAVA_HOME);
  const jdksDir = join(homedir(), '.jdks');
  if (existsSync(jdksDir)) {
    for (const name of readdirSync(jdksDir).sort().reverse()) homes.push(join(jdksDir, name));
  }
  const programRoots = isWindows
    ? [process.env.ProgramFiles, process.env.ProgramFiles ? join(process.env.ProgramFiles, 'Eclipse Adoptium') : ''].filter(Boolean)
    : ['/usr/lib/jvm'];
  for (const root of programRoots) {
    if (existsSync(root)) for (const name of readdirSync(root).sort().reverse()) homes.push(join(root, name));
  }
  return homes.map(describeJdk).filter(Boolean);
}

const override = process.env.ART_ANDROID_JAVA_HOME;
let jdk = override ? describeJdk(override) : null;
if (override && !jdk) {
  console.error(`[android-apk] ART_ANDROID_JAVA_HOME 无效（需要含 bin/java、bin/javac、bin/jlink）：${override}`);
  process.exit(1);
}
if (!jdk) {
  const all = discoverJdks();
  const envHome = describeJdk(process.env.JAVA_HOME);
  const nonGraal = all.filter((candidate) => !candidate.graal);
  // 当前 JAVA_HOME 不是 GraalVM 时尊重用户选择；否则从 ~/.jdks 等位置挑选可用 JDK。
  jdk = envHome && !envHome.graal ? envHome : nonGraal[0] || envHome || null;
}
if (!jdk) {
  console.error('[android-apk] 未找到可用 JDK（需要 bin/java、bin/javac、bin/jlink）。请设置 ART_ANDROID_JAVA_HOME。');
  process.exit(1);
}
if (!existsSync(gradlew)) {
  console.error(`[android-apk] 找不到 Gradle Wrapper：${gradlew}`);
  process.exit(1);
}

console.log(`[android-apk] 使用 ${task} · JAVA_HOME=${jdk.dir}${jdk.label ? ` (${jdk.label})` : ''}`);
const env = {
  ...process.env,
  JAVA_HOME: jdk.dir,
  PATH: `${join(jdk.dir, 'bin')}${delimiter}${process.env.PATH || ''}`,
};
const result = spawnSync(gradlew, [task], { cwd: androidDir, env, stdio: 'inherit', shell: isWindows });
if (result.error) {
  console.error(`[android-apk] 无法启动 Gradle：${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
