// AOS26: shows a new academy's login once, after its first payment is
// marked as paid. The password is never shown again (only its hash is
// stored), so the owner copies it here.
import { Alert } from '../../../components/ui/Alert.jsx';
import { LoginShown } from '../../../components/LoginShown.jsx';

export function LoginCreated({ academy, login }) {
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="success" title={`${academy.name} is active.`}>
        Its plan has started and its login is ready.
      </Alert>
      <LoginShown login={login} />
    </div>
  );
}
