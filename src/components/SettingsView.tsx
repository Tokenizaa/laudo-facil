import { useState } from 'react';
import { updateOrganization } from '../lib/dataService';
import type { MemberRole, Organization, ReportTemplate } from '../types/domain';
import { TemplatesLibraryView } from './TemplatesLibraryView';

interface SettingsViewProps {
  org: Organization;
  role: MemberRole;
  templates: ReportTemplate[];
  onRefresh: () => Promise<void>;
  onOpenFieldMode: () => void;
}

export function SettingsView({
  org,
  role,
  templates,
  onRefresh,
  onOpenFieldMode,
}: SettingsViewProps) {
  const isAdmin = role === 'admin';
  const [subTab, setSubTab] = useState<'organizacao' | 'modelos' | 'armazenamento'>('modelos');
  const [name, setName] = useState(org.name);
  const [cnpj, setCnpj] = useState(org.cnpj || '');
  const [city, setCity] = useState(org.city || '');
  const [stateUf, setStateUf] = useState(org.state || '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setMessage(null);
    try {
      await updateOrganization(org.id, {
        name: name.trim(),
        cnpj: cnpj.trim() || undefined,
        city: city.trim() || undefined,
        state: stateUf.trim().toUpperCase() || undefined,
      });
      await onRefresh();
      setMessage({ type: 'ok', text: 'Dados cadastrais da organização atualizados.' });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Falha ao salvar.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900">Configurações</h1>
            <p className="text-sm text-slate-600 mt-1">
              Organização, modelos nativos e referências normativas, modo campo e política de armazenamento.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenFieldMode}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            Abrir Modo Campo (PWA)
          </button>
        </div>

        <div className="flex gap-2 -mb-4">
          {([
            ['modelos', 'Modelos e normas'],
            ['organizacao', 'Dados da organização'],
            ['armazenamento', 'Armazenamento de arquivos'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-2.5 text-sm font-medium border-b-2 cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === key
                  ? 'border-blue-700 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'modelos' ? (
        <TemplatesLibraryView
          orgId={org.id}
          role={role}
          templates={templates}
          onRefresh={onRefresh}
        />
      ) : subTab === 'organizacao' ? (
        <form onSubmit={handleSaveOrg} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Razão social / Nome da empresa</label>
              <input
                disabled={!isAdmin}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">CNPJ</label>
              <input
                disabled={!isAdmin}
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Município</label>
                <input
                  disabled={!isAdmin}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">UF</label>
                <input
                  disabled={!isAdmin}
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) => setStateUf(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase disabled:bg-slate-50"
                />
              </div>
            </div>
          </div>

          {message && (
            <p className={`text-xs ${message.type === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>
              {message.text}
            </p>
          )}

          {isAdmin ? (
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar organização'}
            </button>
          ) : (
            <p className="text-xs text-slate-500">
              Apenas administradores podem alterar os dados cadastrais da organização.
            </p>
          )}
        </form>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-w-3xl text-sm text-slate-700">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Preservação de arquivos originais e integridade
          </h2>
          <p>
            Nenhum arquivo binário (PDF, DOCX, XLSX, DWG, fotografia original ou vídeo) é armazenado dentro dos documentos do Firestore. O banco registra apenas metadados, vínculo com o imóvel, situação de conferência, caminho de armazenamento e hash criptográfico SHA-256.
          </p>
          <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
            <div className="p-3.5">
              <p className="font-semibold text-slate-900">Camada primária — Firebase Storage</p>
              <p className="text-slate-600 mt-0.5">
                Utilizada automaticamente quando as regras do arquivo <code className="font-mono">storage.rules</code> estão publicadas no projeto Firebase. Permite acesso compartilhado entre todos os membros ativos da organização em qualquer dispositivo.
              </p>
            </div>
            <div className="p-3.5">
              <p className="font-semibold text-slate-900">Contingência transparente — Cofre local (IndexedDB)</p>
              <p className="text-slate-600 mt-0.5">
                Caso o envio ao Firebase Storage ainda não esteja autorizado ou o dispositivo esteja sem rede, os bytes originais são preservados no cofre local deste navegador e explicitamente identificados como &quot;Cofre local (aguarda Storage)&quot;.
              </p>
            </div>
            <div className="p-3.5">
              <p className="font-semibold text-slate-900">Exportação em ZIP e PDF consolidado</p>
              <p className="text-slate-600 mt-0.5">
                O pacote ZIP preserva cada arquivo exatamente como foi anexado, organizado apenas nas pastas que contêm arquivos, acompanhado do índice <code className="font-mono">INDICE_DOSSIE.txt</code> com hashes SHA-256.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
