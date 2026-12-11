// AOS26: stand-in for a page whose module isn't built yet.
import { Card } from '../components/ui/Card.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { PageHeader } from '../components/PageHeader.jsx';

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
