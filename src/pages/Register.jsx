import React, { useState, useCallback, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { usePlatform } from '../contexts/PlatformContext';
import { fetchDashboardApi } from '../services/apiConfig';
import { 
  Sparkles, 
  Mail, 
  Lock, 
  User, 
  Phone, 
  KeyRound, 
  UserPlus, 
  AlertCircle, 
  CheckCircle2, 
  Eye, 
  EyeOff, 
  Sun, 
  Moon,
  ShieldCheck,
  MessageSquare,
  ArrowLeft,
  RotateCw
} from 'lucide-react';
import { 
  formatPhoneInput, 
  validatePhone, 
  validateFullName, 
  validateEmail, 
  evaluatePassword,
  formatDisplayPhone
} from '../utils/phoneUtils';
import TurnstileWidget from '../components/TurnstileWidget';

export default function Register() {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const initialInvite = searchParams.get('invite') || searchParams.get('ref') || searchParams.get('code') || '';
  const initialEmail = searchParams.get('email') || '';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(initialInvite);
  const [inviteStatus, setInviteStatus] = useState(null);

  useEffect(() => {
    const clean = (inviteCode || '').trim().toUpperCase();
    if (!clean || clean.length < 3) {
      setInviteStatus(null);
      return;
    }

    let active = true;
    setInviteStatus({ checking: true });

    const timer = setTimeout(async () => {
      try {
        const res = await fetchDashboardApi(`/api/invitations/validate?code=${encodeURIComponent(clean)}`);
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setInviteStatus({ valid: true, referrerName: data.referrerName, type: data.type });
        } else {
          setInviteStatus({ valid: false });
        }
      } catch {
        if (active) setInviteStatus(null);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [inviteCode]);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [touched, setTouched] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Estados para Confirmação do WhatsApp
  const [step, setStep] = useState('form'); // 'form' | 'confirm'
  const [verificationCode, setVerificationCode] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [resendNotice, setResendNotice] = useState('');

  useEffect(() => {
    if (resendTimer <= 0) return;
    const timer = setTimeout(() => setResendTimer((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendTimer]);

  const handleTurnstileVerify = useCallback((token) => {
    setTurnstileToken(token);
    setError('');
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken('');
  }, []);

  const { registerWithInvite } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { platformSettings } = usePlatform();
  const navigate = useNavigate();

  const isWhatsAppRequired = Boolean(platformSettings?.toggles?.whatsappVerification);
  const isAntibotActive =
    platformSettings?.toggles?.antibot !== false &&
    platformSettings?.turnstileEnabled !== false &&
    platformSettings?.antibotEnabled !== false &&
    Boolean(platformSettings?.turnstileSiteKey);

  // Validações reativas em tempo real
  const nameValidation = validateFullName(fullName);
  const emailValidation = validateEmail(email);
  const phoneValidation = validatePhone(phone);
  const passwordEval = evaluatePassword(password);
  const passwordsMatch = password && confirmPassword && password === confirmPassword;

  const handlePhoneChange = (e) => {
    const formatted = formatPhoneInput(e.target.value);
    setPhone(formatted);
  };

  const handleBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    // Marca todos os campos como tocados para exibir feedbacks
    setTouched({
      name: true,
      email: true,
      phone: true,
      password: true,
      confirmPassword: true,
      invite: true,
    });

    if (!nameValidation.isValid) {
      setError(nameValidation.error);
      return;
    }
    if (!emailValidation.isValid) {
      setError(emailValidation.error);
      return;
    }
    if (!phoneValidation.isValid) {
      setError(phoneValidation.error);
      return;
    }
    if (!passwordEval.isValid) {
      setError(passwordEval.error);
      return;
    }
    if (password !== confirmPassword) {
      setError('A confirmação de senha não coincide com a senha digitada.');
      return;
    }
    if (!inviteCode.trim()) {
      setError('Por favor, informe seu código de convite para continuar.');
      return;
    }

    if (isAntibotActive && !turnstileToken) {
      setError('Por favor, aguarde a verificação de segurança para prosseguir.');
      return;
    }

    // 🔒 Se a verificação por WhatsApp estiver ativada nas configurações da plataforma:
    if (isWhatsAppRequired) {
      setLoading(true);
      try {
        const sendRes = await fetchDashboardApi('/api/auth/whatsapp/send-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: phone.trim(),
            name: fullName.trim(),
            email: email.trim(),
            inviteCode: inviteCode.trim().toUpperCase(),
            turnstileToken,
          }),
        });
        const sendData = await sendRes.json().catch(() => ({}));
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
        if (!sendRes.ok) {
          setError(sendData.error || 'Erro ao enviar código para seu WhatsApp.');
          setLoading(false);
          return;
        }
        setStep('confirm');
        setVerificationCode('');
        setResendTimer(60);
        setError('');
        setResendNotice('Código de 6 dígitos enviado para seu WhatsApp!');
        setTimeout(() => setResendNotice(''), 4500);
      } catch (err) {
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
        setError(err.message || 'Erro de conexão ao enviar código via WhatsApp.');
      } finally {
        setLoading(false);
      }
      return;
    }

    // Fluxo padrão direto (quando verificação WhatsApp estiver desativada)
    setLoading(true);

    try {
      await registerWithInvite({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        inviteCode: inviteCode.trim().toUpperCase(),
        turnstileToken,
      });
      navigate('/', { replace: true });
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      if (err.code === 'auth/email-already-in-use') {
        setError('Este e-mail já está cadastrado. Que tal fazer login?');
      } else {
        setError(err.message || 'Falha ao realizar cadastro.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (resendTimer > 0 || verifyingCode) return;
    if (isAntibotActive && !turnstileToken) {
      setError('Por favor, aguarde a verificação de segurança para prosseguir.');
      return;
    }
    setVerifyingCode(true);
    setError('');
    try {
      const sendRes = await fetchDashboardApi('/api/auth/whatsapp/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: phone.trim(),
          name: fullName.trim(),
          email: email.trim(),
          inviteCode: inviteCode.trim().toUpperCase(),
          turnstileToken,
        }),
      });
      const sendData = await sendRes.json().catch(() => ({}));
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      if (!sendRes.ok) {
        setError(sendData.error || 'Erro ao reenviar código.');
        return;
      }
      setResendTimer(60);
      setResendNotice('Novo código de confirmação enviado!');
      setTimeout(() => setResendNotice(''), 4500);
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setError(err.message || 'Falha ao reenviar código.');
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleVerifyCodeAndRegister = async (e) => {
    e.preventDefault();
    const cleanDigits = verificationCode.replace(/\D/g, '');
    if (cleanDigits.length !== 6) {
      setError('Por favor, digite os 6 dígitos numéricos do código.');
      return;
    }

    if (isAntibotActive && !turnstileToken) {
      setError('Por favor, aguarde a verificação de segurança para prosseguir.');
      return;
    }

    setVerifyingCode(true);
    setError('');

    try {
      // 1. Valida o código no backend
      const verRes = await fetchDashboardApi('/api/auth/whatsapp/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: phone.trim(),
          code: cleanDigits,
        }),
      });
      const verData = await verRes.json().catch(() => ({}));
      if (!verRes.ok) {
        setError(verData.error || 'Código incorreto ou expirado.');
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
        setVerifyingCode(false);
        return;
      }

      // 2. Conclui o cadastro enviando o verificationToken
      await registerWithInvite({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        inviteCode: inviteCode.trim().toUpperCase(),
        turnstileToken,
        verificationToken: verData.verificationToken,
      });

      navigate('/', { replace: true });
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      if (err.code === 'auth/email-already-in-use') {
        setError('Este e-mail já está cadastrado. Que tal fazer login?');
      } else {
        setError(err.message || 'Falha ao concluir cadastro.');
      }
    } finally {
      setVerifyingCode(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fcfaff] dark:bg-[#0c0a1a] text-slate-900 dark:text-purple-100 flex flex-col justify-between p-3 sm:p-4 transition-colors">
      {/* Top Bar Mobile com Botão de Tema */}
      <div className="max-w-md w-full mx-auto flex justify-between items-center pt-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-400">
          Vendário
        </span>
        <button
          onClick={toggleTheme}
          aria-label="Alternar modo escuro"
          className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 flex items-center justify-center border border-purple-200/50 dark:border-purple-800/40 transition active:scale-95 shadow-sm"
        >
          {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-purple-600" />}
        </button>
      </div>

      <div className="max-w-md w-full mx-auto my-auto py-4 sm:py-6">
        {/* Header no Estilo App Mobile */}
        <div className="text-center mb-5">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-purple-700 via-purple-600 to-indigo-500 mx-auto flex items-center justify-center shadow-lg shadow-purple-600/30 mb-2">
            <Sparkles className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl font-black bg-gradient-to-r from-purple-700 via-purple-600 to-indigo-600 dark:from-purple-300 dark:via-purple-200 dark:to-indigo-200 bg-clip-text text-transparent">
            Criar sua conta
          </h1>
          <p className="text-xs text-slate-500 dark:text-purple-300/80 mt-0.5">
            Preencha seus dados rapidinho para começar a comprar
          </p>
        </div>

        {/* Card do Formulário */}
        <div className="bg-white dark:bg-[#16122c] border border-purple-100 dark:border-purple-900/60 rounded-3xl p-5 sm:p-6 shadow-xl shadow-purple-900/5">
          {resendNotice && (
            <div className="mb-4 flex items-center gap-2 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-600 dark:text-emerald-400 text-xs font-semibold animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{resendNotice}</span>
            </div>
          )}

          {error && (
            <div className="mb-4 flex items-start gap-2.5 p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-600 dark:text-red-400 text-xs animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-medium">{error}</span>
            </div>
          )}

          {step === 'confirm' ? (
            <form onSubmit={handleVerifyCodeAndRegister} className="space-y-4">
              <div className="text-center py-1">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 mx-auto flex items-center justify-center text-emerald-600 dark:text-emerald-400 mb-2 shadow-md">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-800 dark:text-white">
                  Confirmação via WhatsApp
                </h3>
                <p className="text-xs text-slate-500 dark:text-purple-300/80 mt-0.5">
                  Enviamos um código de 6 dígitos para o número:
                </p>
                <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800 rounded-lg text-xs font-mono font-bold text-purple-700 dark:text-purple-300">
                  <span>{formatDisplayPhone(phone) || phone}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setTurnstileToken('');
                      setTurnstileResetKey((k) => k + 1);
                      setStep('form');
                      setError('');
                    }}
                    className="text-[10px] text-purple-600 dark:text-purple-400 underline hover:text-purple-800 font-sans"
                  >
                    Alterar
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-center text-xs font-bold text-slate-700 dark:text-purple-200 uppercase tracking-wider mb-2">
                  Código de Confirmação *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  required
                  maxLength={6}
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full py-3 bg-purple-50/50 dark:bg-[#100c22] border-2 border-purple-300 dark:border-purple-700 rounded-2xl text-center text-2xl font-mono font-bold tracking-[0.35em] text-purple-800 dark:text-purple-200 placeholder-purple-200 dark:placeholder-purple-800/50 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition"
                />
                <p className="text-[11px] text-center text-slate-400 dark:text-purple-400/60 mt-1.5">
                  Válido por 5 minutos.
                </p>
              </div>

              <TurnstileWidget
                onVerify={handleTurnstileVerify}
                onExpire={handleTurnstileExpire}
                theme={isDark ? 'dark' : 'light'}
                resetKey={turnstileResetKey}
              />

              <button
                type="submit"
                disabled={verifyingCode || verificationCode.replace(/\D/g, '').length !== 6}
                className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 transition active:scale-95"
              >
                {verifyingCode ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirmar e Concluir Cadastro</span>
                  </>
                )}
              </button>

              <div className="pt-2 flex flex-col items-center gap-2 text-xs">
                {resendTimer > 0 ? (
                  <span className="text-slate-400 dark:text-purple-400/70 font-medium">
                    Reenviar código em <strong>00:{String(resendTimer).padStart(2, '0')}</strong>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={verifyingCode}
                    onClick={handleResendCode}
                    className="text-purple-600 dark:text-purple-400 hover:underline font-bold flex items-center gap-1.5"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Reenviar código via WhatsApp
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setTurnstileToken('');
                    setTurnstileResetKey((k) => k + 1);
                    setStep('form');
                    setError('');
                  }}
                  className="text-slate-400 dark:text-purple-400/70 hover:text-slate-600 dark:hover:text-purple-200 flex items-center gap-1 mt-1 text-[11px]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Voltar para os dados cadastrais
                </button>
              </div>
            </form>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {/* Campo: Nome Completo */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-purple-200 uppercase tracking-wider">
                  Nome Completo *
                </label>
                {touched.name && nameValidation.isValid && (
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                    <CheckCircle2 className="w-3 h-3" /> Válido
                  </span>
                )}
              </div>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 dark:text-purple-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  onBlur={() => handleBlur('name')}
                  placeholder="Nome e Sobrenome"
                  className={`w-full pl-10 pr-4 py-2.5 bg-purple-50/40 dark:bg-[#100c22] border rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400/60 focus:outline-none focus:ring-2 focus:ring-purple-600 transition ${
                    touched.name && !nameValidation.isValid
                      ? 'border-red-400 dark:border-red-500/60'
                      : 'border-purple-200 dark:border-purple-800'
                  }`}
                />
              </div>
              {touched.name && !nameValidation.isValid && (
                <p className="text-[10px] text-red-500 mt-1 pl-1">{nameValidation.error}</p>
              )}
            </div>

            {/* Campo: E-mail */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-purple-200 uppercase tracking-wider">
                  E-mail *
                </label>
                {touched.email && emailValidation.isValid && (
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                    <CheckCircle2 className="w-3 h-3" /> Válido
                  </span>
                )}
              </div>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 dark:text-purple-400 absolute left-3.5 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => handleBlur('email')}
                  placeholder="seu@email.com"
                  className={`w-full pl-10 pr-4 py-2.5 bg-purple-50/40 dark:bg-[#100c22] border rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400/60 focus:outline-none focus:ring-2 focus:ring-purple-600 transition ${
                    touched.email && !emailValidation.isValid
                      ? 'border-red-400 dark:border-red-500/60'
                      : 'border-purple-200 dark:border-purple-800'
                  }`}
                />
              </div>
              {touched.email && !emailValidation.isValid && (
                <p className="text-[10px] text-red-500 mt-1 pl-1">{emailValidation.error}</p>
              )}
            </div>

            {/* Campo: Telefone Celular Obrigatório (Formatação Automática) */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-purple-200 uppercase tracking-wider flex items-center gap-1">
                  <span>Telefone Celular *</span>
                  <span className="text-[9px] bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-extrabold px-1.5 py-0.2 rounded">
                    Auth
                  </span>
                </label>
                {touched.phone && phoneValidation.isValid && (
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                    <CheckCircle2 className="w-3 h-3" /> Formatado
                  </span>
                )}
              </div>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 dark:text-purple-400 absolute left-3.5 top-3" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={handlePhoneChange}
                  onBlur={() => handleBlur('phone')}
                  placeholder="(11) 98765-4321"
                  maxLength={15}
                  className={`w-full pl-10 pr-4 py-2.5 bg-purple-50/40 dark:bg-[#100c22] border rounded-xl text-sm font-mono text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400/60 focus:outline-none focus:ring-2 focus:ring-purple-600 transition ${
                    touched.phone && !phoneValidation.isValid
                      ? 'border-red-400 dark:border-red-500/60'
                      : 'border-purple-200 dark:border-purple-800'
                  }`}
                />
              </div>
              {touched.phone && !phoneValidation.isValid && (
                <p className="text-[10px] text-red-500 mt-1 pl-1">{phoneValidation.error}</p>
              )}
            </div>

            {/* Campo: Senha */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-purple-200 uppercase tracking-wider">
                  Senha *
                </label>
                {password && (
                  <span
                    className={`text-[10px] font-bold ${
                      passwordEval.score <= 1
                        ? 'text-red-500'
                        : passwordEval.score <= 2
                        ? 'text-amber-500'
                        : passwordEval.score <= 3
                        ? 'text-blue-500'
                        : 'text-emerald-500'
                    }`}
                  >
                    Força: {passwordEval.label}
                  </span>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 dark:text-purple-400 absolute left-3.5 top-3" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => handleBlur('password')}
                  placeholder="Mínimo 6 caracteres"
                  className={`w-full pl-10 pr-10 py-2.5 bg-purple-50/40 dark:bg-[#100c22] border rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400/60 focus:outline-none focus:ring-2 focus:ring-purple-600 transition ${
                    touched.password && !passwordEval.isValid
                      ? 'border-red-400 dark:border-red-500/60'
                      : 'border-purple-200 dark:border-purple-800'
                  }`}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-3 text-slate-400 hover:text-purple-600 dark:hover:text-purple-300 transition"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Indicador visual de força da senha */}
              {password.length > 0 && (
                <div className="mt-1.5 flex gap-1 h-1">
                  <div
                    className={`flex-1 rounded-full transition-all duration-300 ${
                      passwordEval.score >= 1 ? (passwordEval.score === 1 ? 'bg-red-500' : 'bg-emerald-500') : 'bg-slate-200 dark:bg-purple-950'
                    }`}
                  />
                  <div
                    className={`flex-1 rounded-full transition-all duration-300 ${
                      passwordEval.score >= 2 ? (passwordEval.score === 2 ? 'bg-amber-500' : 'bg-emerald-500') : 'bg-slate-200 dark:bg-purple-950'
                    }`}
                  />
                  <div
                    className={`flex-1 rounded-full transition-all duration-300 ${
                      passwordEval.score >= 3 ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-purple-950'
                    }`}
                  />
                  <div
                    className={`flex-1 rounded-full transition-all duration-300 ${
                      passwordEval.score >= 4 ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-purple-950'
                    }`}
                  />
                </div>
              )}
            </div>

            {/* Campo: Confirmar Senha */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-purple-200 uppercase tracking-wider">
                  Confirmar Senha *
                </label>
                {confirmPassword && passwordsMatch && (
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                    <CheckCircle2 className="w-3 h-3" /> Senhas conferem
                  </span>
                )}
              </div>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-slate-400 dark:text-purple-400 absolute left-3.5 top-3" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  onBlur={() => handleBlur('confirmPassword')}
                  placeholder="Repita sua senha"
                  className={`w-full pl-10 pr-10 py-2.5 bg-purple-50/40 dark:bg-[#100c22] border rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-purple-400/60 focus:outline-none focus:ring-2 focus:ring-purple-600 transition ${
                    touched.confirmPassword && !passwordsMatch
                      ? 'border-red-400 dark:border-red-500/60'
                      : confirmPassword && passwordsMatch
                      ? 'border-emerald-500 dark:border-emerald-500/70'
                      : 'border-purple-200 dark:border-purple-800'
                  }`}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute right-3 top-3 text-slate-400 hover:text-purple-600 dark:hover:text-purple-300 transition"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {touched.confirmPassword && !passwordsMatch && (
                <p className="text-[10px] text-red-500 mt-1 pl-1">As senhas não coincidem.</p>
              )}
            </div>

            {/* Campo: Código de Convite em Destaque */}
            <div className="p-3 bg-purple-50 dark:bg-purple-950/40 border border-purple-300 dark:border-purple-700/60 rounded-2xl mt-1">
              <label className="block text-xs font-black text-purple-700 dark:text-purple-300 uppercase tracking-wider mb-1">
                Código de Convite *
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-purple-600 dark:text-purple-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase().trim())}
                  placeholder="EX: 7K9M-3A8W"
                  className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-[#100c22] border border-purple-300 dark:border-purple-600 rounded-xl text-sm font-bold tracking-widest text-purple-700 dark:text-purple-300 placeholder-purple-300 dark:placeholder-purple-600 focus:outline-none focus:ring-2 focus:ring-purple-600 transition"
                />
              </div>
              {inviteStatus?.checking && (
                <p className="text-[11px] text-purple-600 dark:text-purple-400 flex items-center gap-1.5 mt-1.5 font-medium">
                  <span className="w-2.5 h-2.5 border-2 border-purple-600 border-t-transparent rounded-full animate-spin inline-block" />
                  Verificando convite...
                </p>
              )}
              {inviteStatus?.valid && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 mt-1.5 font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {inviteStatus.referrerName
                    ? `Convite de ${inviteStatus.referrerName} aplicado!`
                    : 'Código de convite oficial válido!'}
                </p>
              )}
              {inviteStatus?.valid === false && (
                <p className="text-[11px] text-rose-500 dark:text-rose-400 flex items-center gap-1.5 mt-1.5 font-medium">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Código de convite não encontrado ou expirado.
                </p>
              )}
              {!inviteStatus && (
                <p className="text-[11px] text-purple-600/80 dark:text-purple-400/80 mt-1">
                  * Insira o código de convite enviado por um amigo ou pela equipe.
                </p>
              )}
            </div>

            <TurnstileWidget
              onVerify={handleTurnstileVerify}
              onExpire={handleTurnstileExpire}
              theme={isDark ? 'dark' : 'light'}
              resetKey={turnstileResetKey}
            />

            {/* Botão de Conclusão */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 bg-gradient-to-r from-purple-700 to-indigo-600 hover:from-purple-800 hover:to-indigo-700 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-purple-600/30 flex items-center justify-center gap-2 transition active:scale-95 pt-3"
            >
              {loading ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>Criar minha conta</span>
                </>
              )}
            </button>
          </form>
          )}

          <div className="mt-4 pt-3.5 border-t border-purple-100 dark:border-purple-900/50 text-center">
            <p className="text-xs text-slate-600 dark:text-purple-300">
              Já tem uma conta?{' '}
              <Link
                to="/login"
                className="font-bold text-purple-700 dark:text-purple-400 hover:underline"
              >
                Entrar
              </Link>
            </p>
          </div>
        </div>
      </div>

      <div className="text-center text-[11px] text-slate-400 dark:text-purple-500/70 pb-1">
        Vendário &copy; 2026 Todos os direitos reservados
      </div>
    </div>
  );
}
