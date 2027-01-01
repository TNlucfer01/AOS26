// AOS26: Bulk printable certificates for a competition (D-55, #18).
// Opens in its own tab without the sidebar; browser Print / Save as PDF produces one PDF.
import { useParams, useSearchParams } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { LogoEmblem } from '../../components/Logo.jsx';
import { usePageTitle } from '../../lib/usePageTitle.js';
import { useApi } from '../../lib/useApi.js';
import { formatDate } from '../../lib/dates.js';

export function CertificatesPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const level = params.get('level');
  const minMarks = params.get('minMarks');
  const academyId = params.get('academyId');
  const body = {};
  if (level) body.level = Number(level);
  if (minMarks) body.minMarks = Number(minMarks);
  if (academyId) body.academyId = Number(academyId);
  const { data, error, reload } = useApi(`/api/owner/competitions/${id}/certificates`, { body });
  const competition = data?.certificates[0]?.competitionName;
  usePageTitle(competition ? `Certificates, ${competition}` : 'Certificates');

  if (error) {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <LoadFailed what="certificates" error={error} onRetry={reload} />
      </main>
    );
  }
  if (!data) {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <Loading what="certificates" />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl bg-surface p-8 text-primary print:max-w-none print:p-0">
      <div className="mb-6 flex items-center justify-between print:hidden">
        <p className="text-sm text-secondary">
          {data.certificates.length} certificate{data.certificates.length === 1 ? '' : 's'} ready
        </p>
        <Button icon="printer" onClick={() => window.print()}>
          Print / Save PDF
        </Button>
      </div>

      <div className="flex flex-col gap-8 print:gap-0">
        {data.certificates.map((cert) => (
          <section
            key={cert.attemptId}
            className="flex min-h-[520px] flex-col items-center justify-between rounded-lg border-4 border-brand p-10 text-center print:min-h-screen print:break-after-page print:rounded-none"
          >
            <div className="flex flex-col items-center gap-2">
              <LogoEmblem size={48} />
              <p className="text-xs font-semibold tracking-widest text-secondary uppercase">
                Markitech · Abacus Online
              </p>
              <h1 className="mt-2 text-2xl font-bold text-primary">Certificate of Achievement</h1>
            </div>

            <div className="flex flex-col gap-3">
              <p className="text-sm text-secondary">This is proudly presented to</p>
              <p className="text-2xl font-bold text-brand">{cert.studentName}</p>
              <p className="text-sm text-secondary">{cert.academyName}</p>
              <p className="mt-2 text-base text-primary">
                for securing <strong>Rank {cert.rankInLevel ?? '—'}</strong> in{' '}
                <strong>{cert.levelName}</strong> ({cert.score}/{cert.outOf} marks)
              </p>
              <p className="text-base font-semibold text-primary">in {cert.competitionName}</p>
            </div>

            <div className="flex w-full items-end justify-between border-t border-subtle pt-6 text-sm text-secondary">
              <span>Date: {formatDate(cert.date)}</span>
              <span>Markitech Abacus Online</span>
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
