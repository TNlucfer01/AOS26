// AOS26: where families download the Student app (student app #17, SD-16). Open
// to everyone; the Student login message and "A new version is ready" lead here.
import { AuthLayout } from '../components/AuthLayout.jsx';
import { Icon } from '../components/ui/Icon.jsx';

// Always the newest release (SD-20).
const APK_URL = 'https://github.com/TNlucfer01/AOS26/releases/latest/download/AOS26-student.apk';

const steps = [
  ['Press Download the app', 'If the phone says the file might be harmful, press Download anyway.'],
  ['Open the file', 'Press Open when it is ready, or find AOS26-student.apk in Downloads.'],
  [
    'Allow the install',
    'The first time, the phone says it can\'t install apps from here. Press Settings, turn on "Allow from this source", then go back.',
  ],
  [
    'Press Install',
    'If Google Play Protect asks, press Scan app, or More details and then Install anyway. It asks because the app is not from the Play Store.',
  ],
  ['Log in', 'Use the login message you got. The username in it is the roll number.'],
];

export function StudentAppPage() {
  return (
    <AuthLayout
      title="Get the Student app"
      subtitle="Abacus Online for students and parents. For Android phones."
    >
      <a
        href={APK_URL}
        className="flex h-12 items-center justify-center gap-2 rounded-md bg-brand px-3 text-base font-semibold text-on-brand transition-colors hover:bg-brand-hover"
      >
        <Icon name="download" />
        Download the app
      </a>
      <h2 className="mt-8 text-base font-semibold text-primary">How to install it</h2>
      <ol className="mt-3 flex list-decimal flex-col gap-3 pl-5 text-sm text-secondary">
        {steps.map(([title, body]) => (
          <li key={title}>
            <p className="font-semibold text-primary">{title}</p>
            <p>{body}</p>
          </li>
        ))}
      </ol>
      <h2 className="mt-6 text-base font-semibold text-primary">A Samsung phone still says no?</h2>
      <p className="mt-1 text-sm text-secondary">
        Open Settings, then Security and privacy, and turn off Auto Blocker. Turn it on again after the
        install.
      </p>
      <h2 className="mt-6 text-base font-semibold text-primary">You have the app already?</h2>
      <p className="mt-1 text-sm text-secondary">
        Do the same to get the newest version. Don&apos;t remove the old one first: it is replaced, and you
        stay logged in.
      </p>
    </AuthLayout>
  );
}
