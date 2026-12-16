import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { HalfFloatType } from 'three';
import { QUALITY_META, type QualityLevel } from '../../stores/ui-store';

export interface PostEffectsProps {
  quality: QualityLevel;
}

/**
 * 后处理链（仅开启泛光的画质档）：
 * - EffectComposer 激活时会强制 gl.toneMapping = NoToneMapping，因此链内必须自带 ACES ToneMapping
 * - saver 档直接返回 null：EffectComposer 卸载后 renderer 自带 ACESFilmic 直接输出，绝不双重 tone mapping
 * - 父级按 quality 作 key 重挂载本组件，切换画质时 composer 释放并以新参数重建
 */
export function PostEffects({ quality }: PostEffectsProps) {
  const meta = QUALITY_META[quality];
  if (!meta.bloom) return null;

  return (
    <EffectComposer multisampling={quality === 'ultra' ? 4 : 0} frameBufferType={HalfFloatType}>
      <Bloom
        mipmapBlur
        luminanceThreshold={0.96}
        luminanceSmoothing={0.26}
        intensity={meta.bloomIntensity * 0.78}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette eskil={false} offset={0.34} darkness={0.28} />
    </EffectComposer>
  );
}

export default PostEffects;
