import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SHARED_KERNEL_VERSION } from '@js/shared';
import { App } from './App';
// 副作用导入：向 hero-live2d-runtime 注册 layer-rig-v1 运行时（无新依赖，按需拉取 rig.json）。
import './assets/hero-live2d-layer-rig';
// 副作用导入：向 hero-live2d-runtime 注册 webgl-rig-v2 自研 WebGL2 分层网格动态立绘运行时。
import './assets/hero-live2d-webgl-rig-v2';
import './index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('#root not found');
}

createRoot(container).render(
  <StrictMode>
    <App sharedVersion={SHARED_KERNEL_VERSION} />
  </StrictMode>,
);
