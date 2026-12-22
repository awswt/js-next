import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MORE_MENU } from '../ui/hud/gameplay-menu-data';

const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const MANIFEST_PATH = path.resolve(
  __dirname,
  '../../../../docs/art/p9-original-asset-evidence/p9-ui-icons-manifest.json',
);

interface ManifestIcon {
  id: string;
  group: string;
  name: string;
  source: { bundle: string; texture: string; file: string; sha256: string; size: [number, number] };
  po: { templateId: string; optimizedPrompt: string; draft: string };
  comfy: { endpoint: string; workflow: string; promptId: string; seed: number };
  output: { file: string; width: number; height: number; bytes: number; sha256: string };
  review: { status: string };
}

interface Manifest {
  schema: string;
  icons: Record<string, ManifestIcon>;
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;

function sha256(filePath: string): string {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

describe('Phase 9.5 UI 图标升级（Phase 9 WP5 管线产物）', () => {
  it('manifest 覆盖本次任务的 32 枚图标（12 玩法入口 / 10 灵兽 / 8 阵型 / 2 头像）且链路留痕完整', () => {
    expect(manifest.schema).toBe('p9.5-ui-icons.v1');
    const groups = Object.values(manifest.icons).reduce<Record<string, number>>((acc, icon) => {
      acc[icon.group] = (acc[icon.group] ?? 0) + 1;
      return acc;
    }, {});
    expect(groups).toEqual({ gameplay: 12, spirits: 10, formations: 8, avatars: 2 });
    expect(Object.keys(manifest.icons)).toHaveLength(32);

    for (const icon of Object.values(manifest.icons)) {
      // 原版底座证据
      expect(icon.source.bundle.length).toBeGreaterThan(0);
      expect(icon.source.texture.length).toBeGreaterThan(0);
      expect(icon.source.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(icon.source.size[0]).toBeGreaterThan(0);
      // promptOptimizer 图生图模板优化留痕
      expect(icon.po.templateId).toBe('image2image-general-optimize');
      expect(icon.po.optimizedPrompt.length).toBeGreaterThan(20);
      // ComfyUI 图生图生成留痕
      expect(icon.comfy.endpoint).toBe('http://127.0.0.1:8188');
      expect(icon.comfy.workflow).toContain('krea2-turbo-ref-edit');
      expect(icon.comfy.promptId.length).toBeGreaterThan(0);
      expect(icon.comfy.promptId).not.toBe('cached');
      expect(Number.isInteger(icon.comfy.seed)).toBe(true);

      // 发布文件与原尺寸
      const publishPath = path.join(PUBLIC_DIR, 'assets/ui', icon.output.file);
      expect(fs.existsSync(publishPath), `缺失发布图标 ${icon.output.file}`).toBe(true);
      const head = fs.readFileSync(publishPath).subarray(0, 12).toString('ascii');
      expect(head.startsWith('RIFF') && head.endsWith('WEBP')).toBe(true);
      expect(icon.output.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(sha256(publishPath)).toBe(icon.output.sha256);
      expect(icon.output.width).toBe(icon.source.size[0]);
      expect(icon.output.height).toBe(icon.source.size[1]);
      expect(icon.output.bytes).toBeGreaterThan(600);
    }
  });

  it('玩法面板 10 个入口与底部快捷 4 项 + 征战按钮均接入升级图标（保留 Lucide 回退）', () => {
    const withAsset = MORE_MENU.filter((entry) => entry.iconAsset);
    expect(withAsset).toHaveLength(10);
    expect(withAsset.map((entry) => entry.modal).sort()).toEqual(
      [
        'adventure',
        'arena',
        'artifact-gem',
        'equipment',
        'growth',
        'p7-pve-towers',
        'pvp',
        'recruit',
        'roster',
        'social',
      ].sort(),
    );
    for (const entry of withAsset) {
      expect(entry.iconAsset).toBe(`/assets/ui/gameplay/${entry.modal}.webp`);
      expect(fs.existsSync(path.join(PUBLIC_DIR, `assets/ui/gameplay/${entry.modal}.webp`))).toBe(true);
      expect(entry.fallbackIcon).toBeDefined();
    }
    const navSource = fs.readFileSync(
      path.join(__dirname, '../ui/hud/BottomNavBar.tsx'),
      'utf8',
    );
    for (const file of ['roster', 'formation', 'equipment', 'recruit', 'campaign']) {
      expect(navSource).toContain(`/assets/ui/gameplay/${file}.webp`);
    }
  });
});
