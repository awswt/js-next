import { useWave7HubModalStore } from './wave7-hub-modal-store';
import { SecretaryModal } from './SecretaryModal';

export function Wave7HubOverlays() {
  const kind = useWave7HubModalStore((s) => s.kind);
  const close = useWave7HubModalStore((s) => s.close);

  return (
    <>
      <SecretaryModal open={kind === 'secretary'} onClose={close} />
    </>
  );
}
