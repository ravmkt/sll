import { useEffect, useState } from 'react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';

type Unit = 'min' | 'h' | 'd';
const MULT: Record<Unit, number> = { min: 1, h: 60, d: 1440 };
const LABEL: Record<Unit, string> = { min: 'Minutos', h: 'Horas', d: 'Dias' };
const MIN = 5;
const MAX = 43200;

const bestUnit = (m: number): Unit => (m > 0 && m % 1440 === 0 ? 'd' : m > 0 && m % 60 === 0 ? 'h' : 'min');

function human(m: number): string {
  if (m >= 1440 && m % 1440 === 0) return `${m / 1440} dia(s)`;
  if (m >= 60 && m % 60 === 0) return `${m / 60} hora(s)`;
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return `${m} minuto(s)`;
}

interface Props {
  title: string;
  hint: string;
  minutes: number;
  onChange: (minutes: number) => void;
  disabled?: boolean;
  /** Sem borda nem fundo: usado dentro de outro card (ex.: card do Pix). */
  bare?: boolean;
  /** Card proprio com o titulo na mesma fonte dos cards de forma de pagamento. */
  rowTitle?: boolean;
}

export default function ExpirationCard({ title, hint, minutes, onChange, disabled, bare, rowTitle }: Props) {
  const [unit, setUnit] = useState<Unit>(bestUnit(minutes));
  const [amount, setAmount] = useState<string>(String(minutes / MULT[bestUnit(minutes)]));

  useEffect(() => {
    const cur = amount === '' ? 0 : Number(amount) * MULT[unit];
    if (cur !== minutes) {
      const u = bestUnit(minutes);
      setUnit(u);
      setAmount(String(minutes / MULT[u]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minutes]);

  const push = (a: string, u: Unit) => {
    setAmount(a);
    setUnit(u);
    onChange(a === '' ? 0 : Number(a) * MULT[u]);
  };
  const bad = minutes < MIN || minutes > MAX;

  const wrap = bare
    ? 'border-t border-[color:var(--sll-tbl-border)] pt-3'
    : rowTitle
      ? 'rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3'
      : 'rounded-xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] p-4 shadow-sm';
  const titleCls = rowTitle ? 'font-semibold text-[color:var(--sll-text)]' : 'sll-th';

  return (
    <section className={wrap}>
      <h3 className={titleCls}>{title}</h3>
      <p className="sll-caption mb-3 mt-1">{hint}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <SllField label="Prazo">
          <input className={sllFieldCls + ' text-center'} inputMode="numeric" disabled={disabled} value={amount}
            onChange={(e) => push(e.target.value.replace(/\D/g, '').slice(0, 6), unit)} />
        </SllField>
        <SllField label="Unidade">
          <select className={sllFieldCls + ' cursor-pointer'} disabled={disabled} value={unit}
            onChange={(e) => push(amount, e.target.value as Unit)}>
            {(Object.keys(LABEL) as Unit[]).map((u) => <option key={u} value={u}>{LABEL[u]}</option>)}
          </select>
        </SllField>
        <div className="flex items-end pb-2 text-sm text-[color:var(--sll-text-muted)]">
          {bad
            ? <span className="font-semibold text-[color:var(--sll-danger)]">Use de 5 minutos a 30 dias.</span>
            : `Equivale a ${human(minutes)}.`}
        </div>
      </div>
    </section>
  );
}