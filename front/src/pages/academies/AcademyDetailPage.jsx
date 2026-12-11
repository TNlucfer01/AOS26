// AOS26: S-07 Academy detail (M04). Who the academy is, how much of its plan
// it has used (bars for students and assessment credits), and every
// assessment it has run. Payments and History tabs come with M06 and M07.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Tabs } from '../../components/ui/Tabs.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { api } from '../../api/client.js';
import { daysFromNow, formatDate } from '../../lib/dates.js';
import { formatCount } from '../../lib/money.js';
import { formatMark } from '../../lib/format.js';
import { StatusBadge } from './components/StatusBadge.jsx';
import { AssessmentStatusBadge } from './components/AssessmentStatusBadge.jsx';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'assessments', label: 'Assessments' },
];

function Fact({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-semibold tracking-overline text-secondary uppercase">{label}</dt>
      <dd className="text-sm text-primary">{children}</dd>
    </div>
  );
}

function Overview({ academy }) {
  if (academy.status === 'pending_payment') {
    return (
      <Alert tone="warning" title="Not paid yet.">
        This academy has no plan or login yet. Mark it as paid from the Academies table.
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="usage-heading"
        className="flex flex-col gap-4 rounded-lg border border-subtle bg-surface p-6"
      >
        <h2 id="usage-heading" className="text-lg font-semibold text-primary">
          Plan usage
        </h2>
        <ProgressBar label="Students" used={academy.studentsUsed} limit={academy.studentLimit} />
        <ProgressBar label="Credits" used={academy.creditsUsed} limit={academy.creditsTotal} />
        <p className="text-sm text-secondary">
          {formatCount(Math.max(academy.creditsTotal - academy.creditsUsed, 0))} assessment credits left. Each
          student who takes an assessment uses 1. Unused credits end with the plan.
        </p>
      </section>
      <dl className="grid gap-6 rounded-lg border border-subtle bg-surface p-6 sm:grid-cols-3">
        <Fact label="Package">
          {academy.packageName} · {academy.months === 1 ? '1 month' : `${academy.months} months`}
        </Fact>
        <Fact label="Plan ends">
          {formatDate(academy.planEndsAt)} ({daysFromNow(academy.planEndsAt)})
        </Fact>
        <Fact label="Assessments run">{formatCount(academy.assessmentsRun)}</Fact>
        <Fact label="Login">{academy.loginUsername}</Fact>
        <Fact label="Added on">{formatDate(academy.createdAt)}</Fact>
      </dl>
    </div>
  );
}

function AssessmentsTab({ academyId }) {
  const [assessments, setAssessments] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    let current = true;
    api(`/api/owner/academies/${academyId}/assessments`)
      .then((d) => current && setAssessments(d.assessments))
      .catch((err) => current && setProblem(err.message));
    return () => {
      current = false;
    };
  }, [academyId]);

  if (problem) return <Alert tone="danger" title={problem} />;
  if (!assessments) {
    return (
      <p className="text-sm text-secondary" role="status">
        Loading assessments…
      </p>
    );
  }

  const columns = [
    {
      key: 'name',
      header: 'Assessment',
      render: (a) => (
        <Link
          to={`/academies/${academyId}/assessments/${a.id}`}
          className="flex flex-col font-semibold text-brand hover:underline"
        >
          {a.name}
          <span className="text-xs font-normal text-secondary">{a.code}</span>
        </Link>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      render: (a) => <span className="tabular-nums">{formatDate(a.sentAt)}</span>,
    },
    {
      key: 'took',
      header: 'Students who took it',
      align: 'right',
      render: (a) => (
        <span className="tabular-nums">
          {a.studentsTook} of {a.studentsAssigned}
        </span>
      ),
    },
    {
      key: 'average',
      header: 'Average mark',
      align: 'right',
      render: (a) => <span className="tabular-nums">{formatMark(a.averageScore, a.outOf)}</span>,
    },
    { key: 'status', header: 'Status', render: (a) => <AssessmentStatusBadge status={a.status} /> },
  ];

  return (
    <Table
      caption="Assessments this academy has run"
      columns={columns}
      rows={assessments}
      empty={{
        icon: 'book',
        title: 'No assessments yet',
        message: 'Assessments show here once the academy sends them to its students.',
      }}
    />
  );
}

export function AcademyDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'assessments' ? 'assessments' : 'overview';
  const [academy, setAcademy] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    let current = true;
    api(`/api/owner/academies/${id}`)
      .then((d) => current && setAcademy(d.academy))
      .catch((err) => current && setProblem(err.message));
    return () => {
      current = false;
    };
  }, [id]);

  if (problem) return <Alert tone="danger" title={problem} />;
  if (!academy) {
    return (
      <p className="text-sm text-secondary" role="status">
        Loading academy…
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/academies"
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
      >
        <Icon name="chevron-left" size={16} />
        Academies
      </Link>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-primary">{academy.name}</h1>
            <StatusBadge status={academy.status} />
          </div>
          {academy.description && <p className="text-sm text-secondary">{academy.description}</p>}
          <p className="text-sm text-secondary">
            {academy.ownerName} · {academy.phone}
            {academy.whatsapp &&
              academy.whatsapp !== academy.phone &&
              ` · WhatsApp ${academy.whatsapp}`} · {academy.email}
          </p>
          {academy.address && <p className="text-sm text-secondary">{academy.address}</p>}
        </div>
        <Button variant="secondary" icon="edit" onClick={() => navigate(`/academies/${academy.id}/edit`)}>
          Edit academy
        </Button>
      </div>

      {academy.status === 'expired' && (
        <Alert tone="danger" title={`Expired on ${formatDate(academy.planEndsAt)} · read-only`}>
          The academy can see its data but can’t add students or send assessments until it renews.
        </Alert>
      )}

      <Tabs
        label="Academy details"
        tabs={TABS}
        value={tab}
        onChange={(next) => setParams(next === 'overview' ? {} : { tab: next }, { replace: true })}
      />
      {tab === 'overview' ? <Overview academy={academy} /> : <AssessmentsTab academyId={academy.id} />}
    </div>
  );
}
