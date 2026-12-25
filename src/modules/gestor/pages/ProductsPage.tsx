import ProductsCatalog from '@/components/products/ProductsCatalog';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { useGestorAccess } from '../hooks/useGestorAccess';

export default function ProductsPage() {
  const { can } = useGestorAccess();

  return (
    <div className="space-y-6">
      <SllPageHeader
        className="mb-0"
        title="Produtos"
        subtitle="Cadastro central de produtos e variações, compartilhado com os módulos do SLL."
      />

      <div className="[&_h1]:hidden [&_h1+p]:hidden">
        <ProductsCatalog
          mode="gestor"
          perms={{
            create: can('produtos', 'criar'),
            edit: can('produtos', 'editar'),
            remove: can('produtos', 'excluir'),
            stock: can('estoque', 'editar'),
            importar: can('produtos', 'criar'),
          }}
        />
      </div>
    </div>
  );
}