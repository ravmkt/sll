import SidebarSupportLinks from '@/components/layout/SidebarSupportLinks';
import type { ElementType } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BellRing, CalendarClock, Code2, DoorOpen, LayoutGrid, LogOut, PanelLeftClose, PanelLeftOpen, Rocket, Users, Zap } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import SidebarTourSlot from '@/components/layout/SidebarTourSlot';

export type PulseTab = 'cronograma' | 'campanhas' | 'alertas' | 'gatilhos' | 'social' | 'boost' | 'widgets' | 'instalacao';

const ITEMS: { id: PulseTab; label: string; icon: ElementType }[] = [
  { id: 'cronograma', label: 'Cronograma', icon: CalendarClock },
  { id: 'campanhas', label: 'Lobby', icon: DoorOpen },
  { id: 'alertas', label: 'Alertas', icon: BellRing },
  { id: 'gatilhos', label: 'Gatilhos', icon: Zap },
  { id: 'social', label: 'Social Proof', icon: Users },
  { id: 'boost', label: 'Boost', icon: Rocket },
  { id: 'widgets', label: 'Widgets', icon: LayoutGrid },
  { id: 'instalacao', label: 'Instalação', icon: Code2 },
];

export function PulseSidebar({
  activeTab, onTabChange, isCollapsed, onToggle,
}: { activeTab: PulseTab; onTabChange: (t: PulseTab) => void; isCollapsed: boolean; onToggle: () => void }) {
  const navigate = useNavigate();
  const { signOut } = useAuth() as { signOut: () => Promise<unknown> | void };
  const isExpanded = !isCollapsed;

  return (
    <aside
      className={`sticky top-[calc(var(--trial-h,0px)_+_3.5rem)] h-[calc(100vh_-_var(--trial-h,0px)_-_3.5rem)] shrink-0 self-start border-r border-slate-200 bg-white transition-all duration-300 ease-in-out flex flex-col z-20 ${
        isExpanded ? 'w-64' : 'w-20'
      }`}
    >
      <div className="flex h-24 items-center justify-center gap-3 border-b border-slate-200 p-4">
        {isExpanded ? (
              <img src="/assets/pulse-logo-wide-transp.png" alt="Pulse" className="h-14 w-auto max-w-full object-contain" />
            ) : (
              <img src="/assets/pulse-logo-ico.png" alt="Pulse" className="h-11 w-11 object-contain" />
            )}
      </div>

      <div className="px-4 pt-3">
        <button
          type="button"
          onClick={onToggle}
          title={isExpanded ? 'Recolher menu' : 'Expandir menu'}
          className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-all ${
            isExpanded ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]'
          }`}
        >
          {isCollapsed ? (
            <PanelLeftOpen size={16} className="shrink-0" />
          ) : (
            <>
              <PanelLeftClose size={16} className="shrink-0" />
              <span>Recolher</span>
            </>
          )}
        </button>
      </div>

      <nav className="flex min-h-0 flex-col overflow-y-auto px-4 py-5 [&::-webkit-scrollbar]:hidden">
        <div className="flex flex-col gap-1">
          {ITEMS.map((it) => {
            const Icon = it.icon;
            const active = activeTab === it.id;
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => onTabChange(it.id)}
                title={!isExpanded ? it.label : undefined}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-4 py-2.5 text-left text-sm transition-all duration-200 ${
                  !isExpanded ? 'justify-center' : ''
                } ${
                  active
                    ? 'bg-[color:var(--sll-b-brand)] font-medium text-white shadow-md shadow-[color:color-mix(in_srgb,var(--sll-b-brand)_20%,transparent)]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)]'
                }`}
              >
                <Icon size={20} className="shrink-0" />
                {isExpanded && <span className="whitespace-nowrap">{it.label}</span>}
              </button>
            );
          })}
        </div>
      
        <SidebarSupportLinks isExpanded={isExpanded} />
      </nav>

      <div className="mt-auto pb-4"><SidebarTourSlot isExpanded={isExpanded} /></div>

      <div className="space-y-2 border-t border-slate-200 px-4 pb-4 pt-3">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          title={!isExpanded ? 'Voltar ao SLL' : undefined}
          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-4 py-2 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] ${
            !isExpanded ? 'justify-center' : 'justify-start'
          }`}
        >
          <ArrowLeft size={18} className="shrink-0" />
          {isExpanded && <span className="whitespace-nowrap">Voltar ao SLL</span>}
        </button>
        <button
          type="button"
          onClick={() => void signOut()}
          title={!isExpanded ? 'Sair da Plataforma' : undefined}
          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-4 py-2 text-xs text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 ${
            !isExpanded ? 'justify-center' : 'justify-start'
          }`}
        >
          <LogOut size={18} className="shrink-0" />
          {isExpanded && <span>Sair da Plataforma</span>}
        </button>
      </div>
    </aside>
  );
}

export default PulseSidebar;
