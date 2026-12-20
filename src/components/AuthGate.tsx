import { Building2, LogIn, Plus } from 'lucide-react';
import { useState } from 'react';
import { createOrganization } from '../lib/dataService';
import { signInWithGoogle } from '../lib/firebase';
import type { Organization } from '../types/domain';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  mode: 'login' | 'onboarding';
  onOrgReady: (org: Organization) => void;
  availableOrgs?: Organization[];
  onSelectOrg?: (org: Organization) => void;
}

export function AuthGate({ mode, onOrgReady, availableOrgs = [], onSelectOrg }: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orgName, setOrgName] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [city, setCity] = useState('São Paulo');
  const [stateCode, setStateCode] = useState('SP');
  const [creating, setCreating] = useState(false);

  const handleLogin = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error(err);
      setError('Não foi possível concluir a autenticação com Google. Tente novamente.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (orgName.trim().length < 2) {
      setError('Informe o nome da empresa ou escritório técnico.');
      return;
    }
    setError(null);
    setCreating(true);
    try {
      const org = await createOrganization({
        name: orgName.trim(),
        cnpj: cnpj.trim() || undefined,
        city: city.trim() || undefined,
        state: stateCode.trim() || undefined,
      });
      onOrgReady(org);
    } catch (err) {
      console.error(err);
      setError('Falha ao registrar organização. Verifique sua conexão e permissões.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12 items-stretch">
      {/* Left visual panel */}
      <div className="relative hidden lg:flex lg:col-span-7 bg-slate-900 overflow-hidden flex-col justify-between p-12">
        <img
          src="/src/assets/images/hero_engineering_studio_1797737137403.jpg"
          alt="Escritório de engenharia de avaliações e vistorias técnicas"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/50 to-slate-900/40" />

        <div className="relative z-10 flex items-center justify-between">
          <span className="font-display text-xl font-semibold tracking-tight text-white">
            BaseTécnica
          </span>
          <span className="text-xs text-slate-300">
            ABNT NBR 14653 · NBR 13752
          </span>
        </div>

        <div className="relative z-10 max-w-xl">
          <h1 className="font-display text-4xl font-semibold tracking-tight text-white leading-tight">
            Avaliações imobiliárias, vistorias e perícias com rigor técnico.
          </h1>
          <p className="mt-4 text-base text-slate-200 leading-relaxed">
            Modelos nativos prontos para operação, motor estatístico reproduzível, registro de campo mobile com suporte offline e isolamento multiempresa.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-6 border-t border-white/15 pt-6 text-slate-200">
            <div>
              <p className="text-2xl font-semibold tabular-nums text-white">6</p>
              <p className="text-xs text-slate-300 mt-1">Modelos nativos</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums text-white">4</p>
              <p className="text-xs text-slate-300 mt-1">Métodos NBR 14653</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums text-white">PWA</p>
              <p className="text-xs text-slate-300 mt-1">Campo e offline</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right auth/onboarding panel */}
      <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-14 bg-white">
        <div className="flex items-center justify-between">
          <span className="font-display text-lg font-semibold text-slate-900 lg:hidden">
            BaseTécnica
          </span>
          <div className="ml-auto">
            <PWAInstallButton />
          </div>
        </div>

        <div className="my-auto py-8 max-w-md w-full mx-auto">
          {mode === 'login' ? (
            <>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Acesso profissional
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Entre com sua conta Google para acessar sua organização, trabalhos técnicos, pesquisas de mercado e laudos versionados.
              </p>

              {error && (
                <div className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={signingIn}
                onClick={handleLogin}
                className="mt-6 w-full inline-flex items-center justify-center gap-2.5 rounded-lg bg-slate-900 px-5 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                {signingIn ? 'Autenticando...' : 'Entrar com Google'}
              </button>

              <p className="mt-6 text-xs text-slate-500 leading-relaxed">
                Isolamento rigoroso por organização (multi-tenant), registro de auditoria imutável e proteção de dados conforme LGPD.
              </p>
            </>
          ) : (
            <>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Configure sua organização
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Crie um ambiente isolado para seu escritório ou atuação autônoma. Você será registrado como administrador inicial.
              </p>

              {availableOrgs.length > 0 && onSelectOrg && (
                <div className="mt-6 space-y-2 border-b border-slate-200 pb-5">
                  <p className="text-xs font-medium text-slate-500">Organizações disponíveis</p>
                  {availableOrgs.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => onSelectOrg(o)}
                      className="w-full flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3 text-left hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-900">
                        <Building2 className="h-4 w-4 text-slate-500" />
                        {o.name}
                      </span>
                      <span className="text-xs text-slate-500">Acessar</span>
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleCreateOrg} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Razão social ou nome do escritório *
                  </label>
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Ex.: Engenharia & Avaliações Silva Ltda."
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    CNPJ (opcional para autônomo)
                  </label>
                  <input
                    type="text"
                    value={cnpj}
                    onChange={(e) => setCnpj(e.target.value)}
                    placeholder="00.000.000/0001-00"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 font-mono focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Cidade</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">UF</label>
                    <input
                      type="text"
                      maxLength={2}
                      value={stateCode}
                      onChange={(e) => setStateCode(e.target.value.toUpperCase())}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 font-mono focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={creating}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-3 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  {creating ? 'Criando organização...' : 'Criar organização e entrar'}
                </button>
              </form>
            </>
          )}
        </div>

        <p className="text-xs text-slate-400">
          BaseTécnica · Plataforma técnica de engenharia diagnóstica e avaliações
        </p>
      </div>
    </div>
  );
}
