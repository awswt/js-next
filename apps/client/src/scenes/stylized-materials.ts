import { Color, type MeshStandardMaterial } from 'three';

export interface CelShadingOptions {
  /** 暗部柔和补光色（二次元画风偏清透蓝紫，杜绝发黑发脏） */
  shadowTint?: string;
  /** 暗部补光强度（0–0.45） */
  shadowLift?: number;
  /** 视角轮廓边光颜色（默认暖金日光） */
  rimColor?: string;
  /** 边缘光锐度指数 */
  rimPower?: number;
  /** 边缘光强度 */
  rimStrength?: number;
  /** 唯一着色器缓存键，避免与未注入材质共享错误 Program */
  cacheKey?: string;
}

/**
 * 为 MeshStandardMaterial 注入原神/璃月风格的三渲二（Cel-Shading / NPR）视觉增强：
 * - 保留 Three.js 原生软阴影、光照、雾效与 InstancedMesh 合批
 * - 在受光过渡区叠加清透蓝紫暗部提亮与轻微色阶收束
 * - 在边缘叠加暖金 Fresnel Rim Light，使建筑屋脊、山岩与草木在晴空下具备鲜明动画轮廓
 * - 严格遵守 HDR NaN-Safety 规范（pow 底数 clamp >= 0.0001、normalize 防零向量）
 */
export function applyCelShading(
  material: MeshStandardMaterial,
  options: CelShadingOptions = {},
): MeshStandardMaterial {
  const shadowTint = new Color(options.shadowTint ?? '#7698d4');
  const shadowLift = options.shadowLift ?? 0.16;
  const rimColor = new Color(options.rimColor ?? '#fff0c4');
  const rimPower = options.rimPower ?? 2.8;
  const rimStrength = options.rimStrength ?? 0.42;
  const cacheKey = options.cacheKey ?? 'js-cel-liyue-v1';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCelShadowTint = { value: shadowTint };
    shader.uniforms.uCelShadowLift = { value: shadowLift };
    shader.uniforms.uCelRimColor = { value: rimColor };
    shader.uniforms.uCelRimPower = { value: rimPower };
    shader.uniforms.uCelRimStrength = { value: rimStrength };

    shader.fragmentShader =
      `uniform vec3 uCelShadowTint;\nuniform float uCelShadowLift;\nuniform vec3 uCelRimColor;\nuniform float uCelRimPower;\nuniform float uCelRimStrength;\n` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 celNormal = normalize(normal + vec3(1e-5));
        vec3 celViewDir = normalize(vViewPosition + vec3(1e-5));
        float celUp = saturate(celNormal.y * 0.5 + 0.5);
        float celNdotV = saturate(dot(celNormal, celViewDir));
        float celRim = pow(max(0.0001, 1.0 - celNdotV), uCelRimPower);
        float celRimMask = smoothstep(0.28, 0.85, celRim) * (0.45 + 0.55 * celUp);
        // 清透蓝紫暗部柔和提亮 + 暖金轮廓边光
        totalEmissiveRadiance += diffuseColor.rgb * uCelShadowTint * uCelShadowLift * (1.0 - celUp * 0.55);
        totalEmissiveRadiance += uCelRimColor * celRimMask * uCelRimStrength;`,
      );
  };

  material.customProgramCacheKey = () => cacheKey;
  material.needsUpdate = true;
  return material;
}
