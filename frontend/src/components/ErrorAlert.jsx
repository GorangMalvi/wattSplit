import { Feedback } from '@/components/molecules';

function ErrorAlert({ message, onRetry }) {
  return <Feedback onRetry={onRetry}>{message}</Feedback>;
}

export default ErrorAlert;
