// AOS26: stand-in for a page whose module isn't built yet.
import { Card } from '../components/Card.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { PageHeader } from '../layout/PageHeader.jsx';

export function ComingSoonPage({ title, module, icon }) {
  return (
    <>
      <PageHeader title={title} />
      <Card>
        <EmptyState
          icon={icon}
          title={`${title} is coming in ${module}`}
          message={`This page is built in module ${module}. See design/modules/ for its screens and rules.`}
        />
      </Card>
    </>
  );
}
