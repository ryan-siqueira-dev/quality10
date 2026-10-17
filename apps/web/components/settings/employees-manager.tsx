'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export interface EmployeeView {
  id: string;
  name: string;
  whatsappSenderId: string | null;
  active: boolean;
}

interface EmployeeRowEditorProps {
  employee: EmployeeView;
}

function EmployeeRowEditor({ employee }: EmployeeRowEditorProps) {
  const router = useRouter();
  const [name, setName] = useState(employee.name);
  const [senderId, setSenderId] = useState(employee.whatsappSenderId ?? '');
  const [active, setActive] = useState(employee.active);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);

  async function save() {
    if (!name.trim()) {
      toast.error('Informe o nome do funcionário.');
      return;
    }
    setBusy('save');
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('employees')
        .update({
          name: name.trim(),
          whatsapp_sender_id: senderId.trim() || null,
          active,
        })
        .eq('id', employee.id);
      if (error) {
        toast.error(`Não foi possível salvar: ${error.message}`);
        return;
      }
      toast.success('Funcionário atualizado.');
      router.refresh();
    } catch {
      toast.error('Não foi possível salvar o funcionário.');
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm(`Excluir o funcionário "${employee.name}"?`)) return;
    setBusy('delete');
    try {
      const supabase = createClient();
      const { error } = await supabase.from('employees').delete().eq('id', employee.id);
      if (error) {
        toast.error(`Não foi possível excluir: ${error.message}`);
        return;
      }
      toast.success('Funcionário excluído.');
      router.refresh();
    } catch {
      toast.error('Não foi possível excluir o funcionário.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <TableRow>
      <TableCell>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-8 w-40"
          aria-label="Nome do funcionário"
        />
      </TableCell>
      <TableCell>
        <Input
          value={senderId}
          onChange={(event) => setSenderId(event.target.value)}
          className="h-8 w-44"
          placeholder="ID do remetente"
          aria-label="ID do remetente WhatsApp"
        />
      </TableCell>
      <TableCell>
        <Checkbox
          checked={active}
          onCheckedChange={(checked) => setActive(checked === true)}
          aria-label="Funcionário ativo"
        />
      </TableCell>
      <TableCell>
        <div className="flex gap-2">
          <Button size="xs" onClick={save} disabled={busy !== null}>
            {busy === 'save' ? 'Salvando…' : 'Salvar'}
          </Button>
          <Button size="xs" variant="destructive" onClick={remove} disabled={busy !== null}>
            {busy === 'delete' ? 'Excluindo…' : 'Excluir'}
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

export function EmployeesManager({ employees }: { employees: EmployeeView[] }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [senderId, setSenderId] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createEmployee(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Informe o nome do funcionário.');
      return;
    }
    setCreating(true);
    try {
      const supabase = createClient();
      const { error: insertError } = await supabase.from('employees').insert({
        name: name.trim(),
        whatsapp_sender_id: senderId.trim() || null,
        active: true,
      });
      if (insertError) {
        setError(insertError.message);
        toast.error(`Não foi possível cadastrar: ${insertError.message}`);
        return;
      }
      toast.success('Funcionário cadastrado.');
      setName('');
      setSenderId('');
      router.refresh();
    } catch {
      setError('Erro inesperado ao cadastrar.');
      toast.error('Erro inesperado ao cadastrar.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={createEmployee} className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-employee-name">Nome</Label>
          <Input
            id="new-employee-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="w-48"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-employee-sender">ID do remetente WhatsApp (opcional)</Label>
          <Input
            id="new-employee-sender"
            value={senderId}
            onChange={(event) => setSenderId(event.target.value)}
            className="w-56"
          />
        </div>
        <Button type="submit" disabled={creating}>
          {creating ? 'Cadastrando…' : 'Cadastrar funcionário'}
        </Button>
        {error ? <p className="w-full text-sm text-destructive">{error}</p> : null}
      </form>

      {employees.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum funcionário cadastrado.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>ID do remetente</TableHead>
                <TableHead>Ativo</TableHead>
                <TableHead>Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((employee) => (
                <EmployeeRowEditor key={employee.id} employee={employee} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
