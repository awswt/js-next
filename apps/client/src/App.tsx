export interface AppProps {
  sharedVersion: string;
}

/** Phase 1 占位外壳：Phase 3 起替换为 3D 浮空岛主城画布与现代新国潮 HUD。 */
export function App({ sharedVersion }: AppProps) {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: 'radial-gradient(circle at 50% 30%, #1b2a4a 0%, #0b1020 70%)',
        color: '#f3e9d2',
        fontFamily: 'system-ui, "Microsoft YaHei", sans-serif',
      }}
    >
      <section style={{ textAlign: 'center' }}>
        <h1 style={{ fontSize: 48, letterSpacing: 8, margin: 0 }}>将神 · 重制版</h1>
        <p style={{ opacity: 0.75 }}>Phase 1 脚手架就绪 · 共享内核 v{sharedVersion}</p>
      </section>
    </main>
  );
}
