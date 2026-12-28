export function DraftRecovery({
  loading,
  onReload,
}: {
  loading: boolean;
  onReload: () => void;
}) {
  return (
    <p>
      Load the saved version to carry on. Your edit is kept, and you can bring
      it back.{' '}
      <button
        type="button"
        className="text-button"
        disabled={loading}
        onClick={onReload}
      >
        Load saved version
      </button>
    </p>
  );
}
