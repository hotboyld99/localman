import { Button, Modal } from '../../components/Modal';

interface Props {
  name: string;
  onSave(): void;
  onDiscard(): void;
  onCancel(): void;
}

export function CloseTabDialog({ name, onSave, onDiscard, onCancel }: Props) {
  return (
    <Modal
      title="Unsaved changes"
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="danger" onClick={onDiscard}>
            Don&apos;t Save
          </Button>
          <Button variant="primary" data-autofocus onClick={onSave}>
            Save
          </Button>
        </>
      }
    >
      <p>
        Save changes to <strong>{name}</strong> before closing?
      </p>
    </Modal>
  );
}
