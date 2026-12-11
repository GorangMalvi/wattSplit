function ErrorAlert({ message, onRetry }) {
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-700">
      <p role="alert" className="text-sm">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary mt-3 min-h-11">
          Retry
        </button>
      )}
    </div>
  );
}

export default ErrorAlert;
