import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { buttonClasses, EmptyState } from '../components/ui';

export default function NotFound() {
  return (
    <EmptyState
      icon={<Search />}
      title="No encontramos esta página"
      description="Puede que el link esté incompleto o que la página ya no exista."
      action={<Link to="/" className={buttonClasses()}>Ir al inicio</Link>}
      className="mt-6"
    />
  );
}
