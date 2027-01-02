// AOS26: where families download the Student app (student app #17, SD-16). Open
// to everyone; the Student login message and "A new version is ready" lead here. The
// link in a login message also logs in with one press (loginLink.js, D-106).
import { useState } from 'react';
import { AuthLayout } from '../components/AuthLayout.jsx';
import { Icon } from '../components/ui/Icon.jsx';
import { loginKeyIn, openAppAddress } from '../lib/loginLink.js';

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
const withLink = ['Log in', 'Press the link in the login message again, then Open the app and log in.'];

const bigButton = 'flex h-12 items-center justify-center gap-2 rounded-md px-3 text-base font-semibold';
const strong = `${bigButton} bg-brand text-on-brand transition-colors hover:bg-brand-hover`;

export function StudentAppPage() {
  const [loginKey] = useState(() => loginKeyIn(window.location.hash));
  const howTo = loginKey ? [...steps.slice(0, -1), withLink] : steps;
  return (
    <AuthLayout
      title="Get the Student app"
      subtitle="Abacus Online for students and parents. For Android phones."
    >
      {loginKey && (
        <div className="mb-6 flex flex-col gap-2">
          <a href={openAppAddress(loginKey, `${window.location.origin}/student-app`)} className={strong}>
            Open the app and log in
          </a>
          <p className="text-sm text-secondary">
            Nothing happens? Then the newest app is not on this phone yet: get it below. The link works for 7
            days. If another child is logged in there, log out first.
          </p>
        </div>
      )}
      <a
        href={APK_URL}
        className={loginKey ? `${bigButton} border border-input text-primary hover:bg-subtle` : strong}
      >
        <Icon name="download" />
        Download the app
      </a>
      <h2 className="mt-8 text-base font-semibold text-primary">How to install it</h2>
      <ol className="mt-3 flex list-decimal flex-col gap-3 pl-5 text-sm text-secondary">
        {howTo.map(([title, body]) => (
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
