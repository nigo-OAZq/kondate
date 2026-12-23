import { Modal } from './Modal'

interface Props {
  message: string
  confirmLabel: string
  closeLabel?: string
  onConfirm(): void
  onClose(): void
}

export function ConfirmDialog({
  message,
  confirmLabel,
  closeLabel = 'やめる',
  onConfirm,
  onClose,
}: Props) {
  return (
    <Modal label={message} onClose={onClose}>
      <p>{message}</p>
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          {closeLabel}
        </button>
        <button type="button" className="danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  )
}
