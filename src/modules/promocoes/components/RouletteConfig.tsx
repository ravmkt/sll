import React, { useState } from 'react';
import { Settings, Dices, Save } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface RouletteSlice {
  id: string;
  label: string;
  discountPct: number;
  probability: number;
  color: string;
}

interface RouletteConfigProps {
  storeId: string;
  campaignId: string;
  initialConfig?: { slices: RouletteSlice[] };
  onSave: (config: any) => void;
}

export function RouletteConfig({ storeId, campaignId, initialConfig, onSave }: RouletteConfigProps) {
  const [slices, setSlices] = useState<RouletteSlice[]>(initialConfig?.slices || [
    { id: '1', label: '10% OFF', discountPct: 10, probability: 50, color: 'var(--sll-brand)' },
    { id: '2', label: 'Frete Grátis', discountPct: 0, probability: 30, color: 'var(--sll-surface)' },
    { id: '3', label: 'Não foi dessa vez', discountPct: 0, probability: 20, color: 'var(--sll-border)' },
  ]);

  const handleSave = () => {
    if (!storeId || !campaignId) {
      console.error('Falha de segurança: storeId ou campaignId ausentes.');
      return;
    }
    onSave({ slices });
  };

  return (
    <Card className="w-full max-w-2xl bg-[color:var(--sll-surface)] border-[color:var(--sll-border)]">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[color:var(--sll-text-primary)]">
          <Dices className="w-5 h-5 text-[color:var(--sll-brand)]" />
          Configuração da Roleta
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {slices.map((slice, index) => (
          <div key={slice.id} className="flex items-end gap-3 p-3 border border-[color:var(--sll-border)] rounded-md">
            <div className="grid gap-2 flex-1">
              <Label htmlFor={label- + slice.id}>Prêmio</Label>
              <Input 
                id={label- + slice.id} 
                value={slice.label} 
                onChange={(e) => {
                  const newSlices = [...slices];
                  newSlices[index].label = e.target.value;
                  setSlices(newSlices);
                }}
              />
            </div>
            <div className="grid gap-2 w-24">
              <Label htmlFor={prob- + slice.id}>Chances (%)</Label>
              <Input 
                id={prob- + slice.id} 
                type="number" 
                value={slice.probability} 
                onChange={(e) => {
                  const newSlices = [...slices];
                  newSlices[index].probability = Number(e.target.value);
                  setSlices(newSlices);
                }}
              />
            </div>
            <div 
              className="w-10 h-10 rounded-md border border-[color:var(--sll-border)] flex-shrink-0"
              style={{ backgroundColor: slice.color }}
            />
          </div>
        ))}
      </CardContent>
      <CardFooter className="flex justify-between border-t border-[color:var(--sll-border)] pt-4">
        <Button variant="outline" className="text-[color:var(--sll-text-secondary)]">
          <Settings className="w-4 h-4 mr-2" />
          Avançado
        </Button>
        <Button onClick={handleSave} className="bg-[color:var(--sll-b-brand)] text-white hover:opacity-90">
          <Save className="w-4 h-4 mr-2" />
          Salvar
        </Button>
      </CardFooter>
    </Card>
  );
}