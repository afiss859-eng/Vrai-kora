import { ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { koraApi, setMemoryAuthToken } from '../lib/api';
import type { UserProfile } from '../types/kora';

interface AuthModalProps {
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
  onContinueWithoutAccount?: () => void;
  defaultTab?: 'login' | 'register' | 'claim_admin';
}

export function AuthModal({
  onClose,
  onAuthenticated,
  onContinueWithoutAccount,
  defaultTab = 'login',
}: AuthModalProps) {
  const [tab, setTab] = useState<'login' | 'register' | 'claim_admin' | 'admin_passcode'>(defaultTab);
  const [bootstrap, setBootstrap] = useState<{ adminClaimed: boolean; envPasscodeConfigured: boolean }>({
    adminClaimed: true,
    envPasscodeConfigured: false,
  });

  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    koraApi
      .getBootstrapStatus()
      .then((status) => {
        setBootstrap(status);
        if (!status.adminClaimed && !status.envPasscodeConfigured && defaultTab === 'claim_admin') {
          setTab('claim_admin');
        }
      })
      .catch(() => {});
  }, [defaultTab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (tab === 'claim_admin') {
        const res = await koraApi.claimAdmin({ email, name, password });
        setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (tab === 'register') {
        const res = await koraApi.register({ email, name, password });
        setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (tab === 'admin_passcode') {
        const res = await koraApi.login({ adminPasscode });
        setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await koraApi.login({ email, password });
        setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur d’authentification.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Authentification KORA"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/15 bg-[#16181F] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-xl font-bold text-white">Compte KORA</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="mt-4 flex flex-wrap gap-1 rounded-xl border border-white/10 bg-[#0D0E12] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              tab === 'login' ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Connexion
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              tab === 'register' ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Créer un compte
          </button>
          {!bootstrap.adminClaimed && !bootstrap.envPasscodeConfigured && (
            <button
              type="button"
              onClick={() => {
                setTab('claim_admin');
                setError(null);
              }}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'claim_admin' ? 'bg-[#14E3A2] text-[#090A0D]' : 'text-[#14E3A2] hover:opacity-85'
              }`}
            >
              Config. Admin
            </button>
          )}
          {bootstrap.envPasscodeConfigured && (
            <button
              type="button"
              onClick={() => {
                setTab('admin_passcode');
                setError(null);
              }}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'admin_passcode' ? 'bg-[#14E3A2] text-[#090A0D]' : 'text-[#14E3A2] hover:opacity-85'
              }`}
            >
              Code Admin
            </button>
          )}
        </div>

        {tab === 'claim_admin' && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#14E3A2]/30 bg-[#14E3A2]/10 p-3 text-xs text-[#A5F6DA]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#14E3A2]" aria-hidden="true" />
            <span>
              Première configuration : créez le compte administrateur initial pour gérer les fournisseurs, lecteurs et clés API de KORA. Cette étape est verrouillée dès création.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {tab === 'admin_passcode' ? (
            <div>
              <label className="block text-xs font-medium text-zinc-300">Code secret administrateur</label>
              <input
                type="password"
                required
                value={adminPasscode}
                onChange={(e) => setAdminPasscode(e.target.value)}
                placeholder="Saisir le code configuré côté serveur"
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
          ) : (
            <>
              {(tab === 'register' || tab === 'claim_admin') && (
                <div>
                  <label className="block text-xs font-medium text-zinc-300">Nom complet</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex : Awa Ouédraogo"
                    className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-300">Adresse e-mail</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nom@exemple.com"
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300">
                  Mot de passe {tab === 'claim_admin' ? '(8 caractères min.)' : ''}
                </label>
                <input
                  type="password"
                  required
                  minLength={tab === 'claim_admin' ? 8 : 6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </>
          )}

          {error && <p className="text-xs font-medium text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-[#14E3A2] px-4 py-2.5 text-sm font-bold text-[#090A0D] transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            {submitting
              ? 'Validation...'
              : tab === 'claim_admin'
                ? 'Initialiser l’administrateur'
                : tab === 'register'
                  ? 'Créer mon compte'
                  : 'Se connecter'}
          </button>
        </form>

        {onContinueWithoutAccount && (
          <div className="mt-4">
            <div className="relative flex items-center py-2">
              <div className="flex-grow border-t border-white/10" />
              <span className="mx-3 shrink-0 text-xs text-zinc-500">ou</span>
              <div className="flex-grow border-t border-white/10" />
            </div>
            <button
              type="button"
              onClick={() => {
                onContinueWithoutAccount();
                onClose();
              }}
              className="mt-2 w-full rounded-full border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:border-[#14E3A2]/50 hover:text-white"
            >
              Continuer sans compte
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
