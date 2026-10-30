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
    <TableRow className="block px-2 py-2 sm:table-row sm:p-0">
      <TableCell className="block sm:table-cell">
        <span className="mb-1 block text-xs text-fg-muted sm:hidden">Nome</span>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-8 w-full sm:w-40"
          aria-label="Nome do funcionário"
        />
      </TableCell>
      <TableCell className="block sm:table-cell">
        <span className="mb-1 block text-xs text-fg-muted sm:hidden">ID do remetente</span>
        <Input
          value={senderId}
          onChange={(event) => setSenderId(event.target.value)}
          className="h-8 w-full sm:w-44"
          placeholder="ID do remetente"
          aria-label="ID do remetente WhatsApp"
        />
      </TableCell>
      <TableCell className="block sm:table-cell">
        <span className="mr-2 text-xs text-fg-muted sm:hidden">Ativo</span>
        <Checkbox
          checked={active}
          onCheckedChange={(checked) => setActive(checked === true)}
          aria-label="Funcionário ativo"
        />
      </TableCell>
      <TableCell className="block sm:table-cell">
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={save} disabled={busy !== null}>
            {busy === 'save' ? 'Salvando…' : 'Salvar'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={remove}
            disabled={busy !== null}
          >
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
    <section className="rounded-md border border-border bg-card shadow-[var(--shadow-resting)]">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-base font-semibold text-fg-default">Funcionários</h2>
          <p className="text-xs text-fg-muted">
            Funcionários disponíveis para associação com os veículos. O ID do remetente é usado pelo
            worker para reconhecer quem enviou a foto.
          </p>
        </div>
        <Button type="submit" form="employee-create-form" size="sm" disabled={creating}>
          {creating ? 'Cadastrando…' : 'Cadastrar funcionário'}
        </Button>
      </header>

      <div className="flex flex-col gap-3 px-4 py-4">
        <form id="employee-create-form" onSubmit={createEmployee} className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-employee-name" className="text-xs font-semibold text-fg-default">
              Nome
            </Label>
            <Input
              id="new-employee-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-employee-sender" className="text-xs font-semibold text-fg-default">
              ID do remetente WhatsApp (opcional)
            </Label>
            <Input
              id="new-employee-sender"
              value={senderId}
              onChange={(event) => setSenderId(event.target.value)}
            />
          </div>
        </form>

        {error ? <p className="text-xs text-danger">{error}</p> : null}

        {employees.length === 0 ? (
          <p className="text-sm text-fg-muted">Nenhum funcionário cadastrado.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <Table>
              <TableHeader className="sr-only sm:not-sr-only">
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
    </section>
  );
}
