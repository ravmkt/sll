import { Link, useLocation } from 'react-router-dom';
import { Lightbulb, MessageSquarePlus } from 'lucide-react';

const SUPPORT_ITEMS = [
  { name: 'Insights do Noah', icon: Lightbulb, path: '/dashboard/dicas' },
  { name: 'Suporte', icon: MessageSquarePlus, path: '/dashboard/suporte' },
];

export default function SidebarSupportLinks({ isExpanded = true }: { isExpanded?: boolean }) {
  const { pathname } = useLocation();

  return (
    <div className="mt-5">
      {isExpanded ? (
        <p className="mb-1.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--sll-text)]">
          Apoio
        </p>
      ) : (
        <div className="mx-3 mb-2 border-t border-[color:var(--sll-border)]" />
      )}
      <div className="flex flex-col gap-1">
        {SUPPORT_ITEMS.map((it) => {
          const Icon = it.icon;
          const active = pathname === it.path || pathname.startsWith(it.path + '/');
          return (
            <Link
              key={it.path}
              to={it.path}
              title={!isExpanded ? it.name : undefined}
              className={`flex items-center gap-3 rounded-lg px-4 py-2.5 text-sm transition-all duration-200 ${
                !isExpanded ? 'justify-center' : ''
              } ${
                active
                  ? 'bg-[color:var(--sll-b-brand)] font-medium text-white shadow-md shadow-[color:color-mix(in_srgb,var(--sll-b-brand)_20%,transparent)]'
                  : 'text-[color:var(--sll-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-b-brand)]'
              }`}
            >
              <Icon size={20} className="shrink-0" />
              {isExpanded && <span className="whitespace-nowrap">{it.name}</span>}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
