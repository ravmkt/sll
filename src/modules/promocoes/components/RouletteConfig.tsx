import { useMemo, useState } from 'react';
import { Dices, Plus, Save, Trash2 } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface RouletteSlice {
  id: string;
  label: string;
  discountPct: number;
  probability: number;
}

export interface RouletteConfigValue {
  slices: RouletteSlice[];
}

export const DEFAULT_ROULETTE_CONFIG: RouletteConfigValue = {
  slices: [
    { id: '1', label: '10% OFF', discountPct: 10, probability: 50 },
    { id: '2', label: 'Frete Grátis', discountPct: 0, probability: 30 },
    { id: '3', label: 'Não foi dessa vez', discountPct: 0, probability: 20 },
  ],
};

export function normalizeRouletteConfig(raw: unknown): RouletteConfigValue {
  const slices = (raw as { slices?: unknown } | null)?.slices;
  if (Array.isArray(slices) && slices.length > 0) return { slices: slices as RouletteSlice[] };
  return DEFAULT_ROULETTE_CONFIG;
}

interface RouletteConfigProps {
  initialConfig: RouletteConfigValue;
  saving?: boolean;
  onSave: (config: RouletteConfigValue) => void | Promise<void>;
}

export function RouletteConfig({ initialConfig, saving = false, onSave }: RouletteConfigProps) {
  const [slices, setSlices] = useState<RouletteSlice[]>(initialConfig.slices);

  const total = useMemo(() => slices.reduce((acc, s) => acc + (Number(s.probability) || 0), 0), [slices]);
  const valid = total === 100 && slices.length >= 2 && slices.every((s) => s.label.trim().length > 0);

  const update = (id: string, patch: Partial<RouletteSlice>) =>
    setSlices((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const add = () =>
    setSlices((prev) => [
      ...prev,
      { id: crypto.randomUUID(), label: 'Novo prêmio', discountPct: 0, probability: 0 },
    ]);

  const remove = (id: string) => setSlices((prev) => prev.filter((s) => s.id !== id));

  return (
    <Card className="w-full max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[color:var(--sll-p-text)]">
          <Dices className="h-5 w-5 text-[color:var(--sll-b-brand)]" />
          Configuração da Roleta
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {slices.map((slice) => (
          <div key={slice.id} className="flex items-end gap-3 rounded-md border p-3">
            <div className="grid flex-1 gap-2">
              <Label htmlFor={`label-${slice.id}`}>Prêmio</Label>
              <Input
                id={`label-${slice.id}`}
                value={slice.label}
                onChange={(e) => update(slice.id, { label: e.target.value })}
              />
            </div>
            <div className="grid w-24 gap-2">
              <Label htmlFor={`prob-${slice.id}`}>Chances (%)</Label>
              <Input
                id={`prob-${slice.id}`}
                type="number"
                min={0}
                max={100}
                value={slice.probability}
                onChange={(e) => update(slice.id, { probability: Number(e.target.value) })}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => remove(slice.id)}
              disabled={slices.length <= 2}
              title="Remover prêmio"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" onClick={add}>
          <Plus className="mr-2 h-4 w-4" />
          Adicionar prêmio
        </Button>
        <p className={total === 100 ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}>
          Soma das chances: {total}% {total === 100 ? '' : '(precisa fechar em 100%)'}
        </p>
      </CardContent>
      <CardFooter className="flex justify-end border-t pt-4">
        <Button
          type="button"
          disabled={!valid || saving}
          onClick={() => void onSave({ slices })}
          className="bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
        >
          <Save className="mr-2 h-4 w-4" />
          {saving ? 'Salvando...' : 'Salvar'}
        </Button>
      </CardFooter>
    </Card>
  );
}