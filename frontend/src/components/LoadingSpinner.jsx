function LoadingSpinner() {
  return (
    <div role="status" className="flex items-center justify-center py-12">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="h-10 w-10 rounded-full border-4 border-indigo-200 border-t-indigo-600 motion-safe:animate-spin" />
    </div>
  );
}

export default LoadingSpinner;
