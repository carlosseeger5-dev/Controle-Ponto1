/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Clock, 
  ChevronLeft, 
  ChevronRight, 
  TrendingUp, 
  Plus, 
  Settings2, 
  Download, 
  History as HistoryIcon,
  X,
  MoreVertical,
  Trash2,
  Edit2,
  LogOut,
  Users,
  UserPlus,
  Shield,
  Lock,
  User as UserIcon,
  ExternalLink,
  RefreshCw
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type User = {
  id: number;
  username: string;
  role: 'admin' | 'user';
};

type Log = {
  id: number;
  date: string;
  entry_time: string | null;
  exit_time: string | null;
  overtime_minutes: number;
};

type Adjustment = {
  id: number;
  date: string;
  minutes: number;
  description: string;
};

type Status = {
  today: Log;
  totalBankMinutes: number;
  monthBankMinutes: number;
};

const getSafeItem = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(getSafeItem('token'));
  
  const [currentDate, setCurrentDate] = useState(new Date());
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState<{ logs: Log[], adjustments: Adjustment[] }>({ logs: [], adjustments: [] });
  const [loading, setLoading] = useState(true);
  
  // Modals
  const [showLogModal, setShowLogModal] = useState(false);
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState<{ id: number, type: 'log' | 'adj' } | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [resettingPasswordUserId, setResettingPasswordUserId] = useState<number | null>(null);
  const [newPasswordForUser, setNewPasswordForUser] = useState('');
  const [editingLog, setEditingLog] = useState<Log | null>(null);
  const [editingAdjustment, setEditingAdjustment] = useState<Adjustment | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Auth Forms
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    setIsInIframe(window.self !== window.top);
  }, []);

  // Safe LocalStorage
  const safeStorage = {
    getItem: getSafeItem,
    setItem: (key: string, value: string) => {
      try {
        localStorage.setItem(key, value);
      } catch (e) {
        console.warn('Storage access denied', e);
      }
    },
    removeItem: (key: string) => {
      try {
        localStorage.removeItem(key);
      } catch (e) {
        console.warn('Storage access denied', e);
      }
    }
  };

  // Password Change Forms
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPasswordForm, setNewPasswordForm] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  // Admin Forms
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'user'>('user');

  const getTodayLocal = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // Forms
  const [logDate, setLogDate] = useState(getTodayLocal());
  const [logEntry, setLogEntry] = useState('08:00');
  const [logExit, setLogExit] = useState('18:00');
  
  const [adjHours, setAdjHours] = useState('');
  const [adjMinutes, setAdjMinutes] = useState('');
  const [adjDesc, setAdjDesc] = useState('');

  const [isSaving, setIsSaving] = useState(false);

  const apiFetch = async (url: string, options: any = {}) => {
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...options.headers
    };
    try {
      const res = await fetch(url, { ...options, headers });
      if (res.status === 401 || res.status === 403) {
        handleLogout();
        throw new Error('Sessão expirada ou acesso negado');
      }
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Erro no servidor: ${res.status}`);
      }
      return res;
    } catch (e: any) {
      console.error('API Error:', e);
      setGlobalError(e.message);
      throw e;
    }
  };

  const fetchStatus = async () => {
    if (!token) return;
    try {
      const month = currentDate.getMonth() + 1;
      const year = currentDate.getFullYear();
      const res = await apiFetch(`/api/status?month=${month}&year=${year}`);
      const data = await res.json();
      setStatus(data);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchHistory = async () => {
    if (!token) return;
    try {
      const month = currentDate.getMonth() + 1;
      const year = currentDate.getFullYear();
      const res = await apiFetch(`/api/history?month=${month}&year=${year}`);
      const data = await res.json();
      setHistory(data);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchUsers = async () => {
    if (!token || user?.role !== 'admin') return;
    try {
      const res = await apiFetch('/api/admin/users');
      const data = await res.json();
      setAllUsers(data);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    const storedUser = safeStorage.getItem('user');
    if (storedUser && token) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (e) {
        console.error('Failed to parse user', e);
      }
    }
  }, []);

  useEffect(() => {
    if (token) {
      const init = async () => {
        await Promise.all([fetchStatus(), fetchHistory()]);
        setLoading(false);
      };
      init();
    } else {
      setLoading(false);
    }
  }, [currentDate, token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername, password: loginPassword })
      });
      const data = await res.json();
      if (res.ok) {
        safeStorage.setItem('token', data.token);
        safeStorage.setItem('user', JSON.stringify(data.user));
        setToken(data.token);
        setUser(data.user);
      } else {
        setAuthError(data.error);
      }
    } catch (e) {
      setAuthError('Erro de conexão');
    }
  };

  const handleLogout = () => {
    safeStorage.removeItem('token');
    safeStorage.removeItem('user');
    setToken(null);
    setUser(null);
    setStatus(null);
    setHistory({ logs: [], adjustments: [] });
    setShowPasswordModal(false);
    setShowAdminModal(false);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (newPasswordForm !== confirmNewPassword) {
      setPasswordError('As novas senhas não coincidem');
      return;
    }

    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword: newPasswordForm })
      });
      const data = await res.json();
      if (res.ok) {
        setPasswordSuccess('Senha alterada com sucesso!');
        setCurrentPassword('');
        setNewPasswordForm('');
        setConfirmNewPassword('');
        setTimeout(() => {
          setShowPasswordModal(false);
          setPasswordSuccess('');
        }, 2000);
      } else {
        setPasswordError(data.error);
      }
    } catch (e) {
      setPasswordError('Erro ao alterar senha');
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ username: newUsername, password: newPassword, role: newRole })
      });
      if (res.ok) {
        setNewUsername('');
        setNewPassword('');
        fetchUsers();
      } else {
        const data = await res.json();
        alert(data.error);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteUser = async (id: number) => {
    if (!confirm('Excluir este usuário e todos os seus dados?')) return;
    try {
      const res = await apiFetch(`/api/admin/users/${id}`, { method: 'DELETE' });
      if (res.ok) fetchUsers();
    } catch (e) {
      console.error(e);
    }
  };

  const handleResetUserPassword = async (id: number) => {
    if (!newPasswordForUser) return;
    try {
      const res = await apiFetch(`/api/admin/users/${id}/password`, {
        method: 'PUT',
        body: JSON.stringify({ newPassword: newPasswordForUser })
      });
      if (res.ok) {
        alert('Senha alterada com sucesso!');
        setResettingPasswordUserId(null);
        setNewPasswordForUser('');
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRecalculateMyBank = async () => {
    try {
      const res = await apiFetch('/api/recalculate-my-bank', { method: 'POST' });
      if (res.ok) {
        await fetchStatus();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRecalculateBank = async (id: number) => {
    try {
      const res = await apiFetch(`/api/admin/recalculate-bank/${id}`, { method: 'POST' });
      if (res.ok) {
        alert('Saldo recalculado com sucesso!');
        fetchStatus();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleExportPDF = () => {
    const doc = new jsPDF();
    const monthName = currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    
    // Header
    doc.setFontSize(20);
    doc.setTextColor(15, 23, 42); // slate-900
    doc.text('Relatório de Banco de Horas', 14, 22);
    
    doc.setFontSize(12);
    doc.setTextColor(100, 116, 139); // slate-500
    doc.text(`Colaborador: ${user?.username}`, 14, 32);
    doc.text(`Período: ${monthName}`, 14, 38);
    doc.text(`Saldo do Mês: ${formatMinutes(status?.monthBankMinutes || 0)}`, 14, 44);
    doc.text(`Saldo Acumulado: ${formatMinutes(status?.totalBankMinutes || 0)}`, 14, 50);

    // Combine logs and adjustments
    const allEntries = [
      ...history.logs.map(l => ({
        date: l.date,
        type: 'Ponto',
        details: `${l.entry_time} - ${l.exit_time}`,
        overtime: l.overtime_minutes
      })),
      ...history.adjustments.map(a => ({
        date: a.date,
        type: 'Ajuste',
        details: a.description,
        overtime: a.minutes
      }))
    ].sort((a, b) => b.date.localeCompare(a.date));

    const totalOvertime = allEntries.reduce((acc, curr) => acc + curr.overtime, 0);

    const tableData = [
      ...allEntries.map(entry => [
        new Date(entry.date + 'T12:00:00').toLocaleDateString('pt-BR'),
        entry.type,
        entry.details,
        formatMinutes(entry.overtime)
      ]),
      [{ content: 'TOTAL DO PERÍODO', colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } }, { content: formatMinutes(totalOvertime), styles: { fontStyle: 'bold' } }]
    ];

    autoTable(doc, {
      startY: 60,
      head: [['Data', 'Tipo', 'Detalhes', 'Horas Extras']],
      body: tableData,
      headStyles: { fillColor: [15, 23, 42] },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { top: 60 },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42] }
    });

    doc.save(`ponto-${user?.username}-${monthName.replace(' ', '-')}.pdf`);
  };

  const handleOpenLogModal = () => {
    if (!editingLog) {
      setLogDate(getTodayLocal());
    }
    setShowLogModal(true);
  };

  const handleOpenAdjustModal = () => {
    if (!editingAdjustment) {
      setLogDate(getTodayLocal());
    }
    setShowAdjustModal(true);
  };

  const handlePrevMonth = () => {
    setCurrentDate(prev => {
      const d = new Date(prev);
      d.setMonth(d.getMonth() - 1);
      return d;
    });
  };

  const handleNextMonth = () => {
    setCurrentDate(prev => {
      const d = new Date(prev);
      d.setMonth(d.getMonth() + 1);
      return d;
    });
  };

  const handleLogDay = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    const method = editingLog ? 'PUT' : 'POST';
    const url = editingLog ? `/api/logs/${editingLog.id}` : '/api/log-day';
    
    try {
      const res = await apiFetch(url, {
        method,
        body: JSON.stringify({ date: logDate, entry_time: logEntry, exit_time: logExit })
      });
      
      let data: any = {};
      const contentType = res.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        data = await res.json();
      } else {
        const text = await res.text();
        data = { error: 'Erro inesperado do servidor.' };
      }

      if (res.ok) {
        const logMonth = new Date(logDate + 'T12:00:00').getMonth();
        const currentMonth = currentDate.getMonth();
        
        if (logMonth !== currentMonth && !editingLog) {
          alert(`Registro salvo com sucesso no mês de ${new Date(logDate + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long' })}!`);
        }

        setShowLogModal(false);
        setEditingLog(null);
        await Promise.all([fetchStatus(), fetchHistory()]);
      } else {
        console.error('Erro retornado pelo servidor:', data.error);
        alert(data.error || 'Erro desconhecido ao salvar');
      }
    } catch (e: any) {
      console.error('Erro na requisição:', e);
      alert('Erro ao salvar registro: ' + (e.message || 'Erro de conexão'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const h = parseInt(adjHours) || 0;
    const m = parseInt(adjMinutes) || 0;
    
    const isNegative = adjHours.startsWith('-') || h < 0;
    const totalMinutes = (h * 60) + (isNegative ? -Math.abs(m) : m);

    const method = editingAdjustment ? 'PUT' : 'POST';
    const url = editingAdjustment ? `/api/adjustments/${editingAdjustment.id}` : '/api/adjust';

    try {
      const res = await apiFetch(url, {
        method,
        body: JSON.stringify({ minutes: totalMinutes, description: adjDesc, date: logDate })
      });
      if (res.ok) {
        setShowAdjustModal(false);
        setEditingAdjustment(null);
        setAdjHours('');
        setAdjMinutes('');
        setAdjDesc('');
        await Promise.all([fetchStatus(), fetchHistory()]);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteLog = async (id: number) => {
    setOpenMenuId(null);
    try {
      const res = await apiFetch(`/api/logs/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setShowConfirmDelete(null);
        await Promise.all([fetchStatus(), fetchHistory()]);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteAdjustment = async (id: number) => {
    setOpenMenuId(null);
    try {
      const res = await apiFetch(`/api/adjustments/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setShowConfirmDelete(null);
        await Promise.all([fetchStatus(), fetchHistory()]);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const startEditLog = (log: Log) => {
    setEditingLog(log);
    setLogDate(log.date);
    setLogEntry(log.entry_time || '08:00');
    setLogExit(log.exit_time || '18:00');
    setShowLogModal(true);
    setOpenMenuId(null);
  };

  const startEditAdjustment = (adj: Adjustment) => {
    setEditingAdjustment(adj);
    setLogDate(adj.date);
    const h = Math.floor(Math.abs(adj.minutes) / 60);
    const m = Math.abs(adj.minutes) % 60;
    setAdjHours(adj.minutes < 0 ? `-${h}` : `${h}`);
    setAdjMinutes(`${m}`);
    setAdjDesc(adj.description);
    setShowAdjustModal(true);
    setOpenMenuId(null);
  };

  const formatMinutes = (mins: number | undefined | null) => {
    if (mins === undefined || mins === null || isNaN(mins)) return '0h 00m';
    const sign = mins < 0 ? '-' : '';
    const h = Math.floor(Math.abs(mins) / 60);
    const m = Math.abs(mins) % 60;
    return `${sign}${h}h ${String(m).padStart(2, '0')}m`;
  };

  const monthName = currentDate.toLocaleDateString('pt-BR', { month: 'long' });
  const capitalizedMonth = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  if (loading) return (
    <div className="min-h-screen bg-white flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600"></div>
    </div>
  );

  if (!token) return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
      {globalError && (
        <div className="bg-red-600 text-white p-2 text-center text-xs fixed top-0 left-0 right-0 z-[100] flex justify-between items-center px-4">
          <span>{globalError}</span>
          <button onClick={() => setGlobalError(null)} className="p-1"><X size={12} /></button>
        </div>
      )}
      
      {isInIframe && (
        <div className="mb-6 w-full max-w-md bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col items-center gap-3 text-center">
          <p className="text-xs text-amber-800 font-medium">
            Para melhor funcionamento no celular, abra em uma nova aba:
          </p>
          <button 
            onClick={() => window.open(window.location.href, '_blank')}
            className="flex items-center gap-2 bg-amber-600 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-sm active:scale-95 transition-transform"
          >
            <ExternalLink size={14} />
            ABRIR EM NOVA ABA
          </button>
        </div>
      )}

      <motion.div 
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
        className="bg-white w-full max-w-md rounded-3xl p-8 shadow-2xl"
      >
        <h2 className="text-2xl font-bold text-center text-slate-800 mb-8">Login</h2>
        
        <form onSubmit={handleLogin} className="space-y-6">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Usuário</label>
            <div className="relative">
              <UserIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                value={loginUsername} 
                onChange={e => setLoginUsername(e.target.value)}
                className="w-full bg-slate-50 border border-slate-100 rounded-xl pl-12 pr-4 py-4 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-slate-900"
                placeholder="admin"
              />
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Senha</label>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="password" 
                value={loginPassword} 
                onChange={e => setLoginPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-100 rounded-xl pl-12 pr-4 py-4 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-slate-900"
                placeholder="••••••••"
              />
            </div>
          </div>
          {authError && <p className="text-rose-500 text-xs font-bold text-center">{authError}</p>}
          <button 
            type="submit" 
            className="w-full bg-[#0F172A] text-white py-4 rounded-xl font-bold shadow-lg shadow-slate-900/20 active:scale-95 transition-all"
          >
            Entrar
          </button>
          <div className="h-10"></div> {/* Spacer for mobile keyboard */}
        </form>
      </motion.div>
    </div>
  );

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans pb-20">
      {globalError && (
        <div className="bg-red-600 text-white p-2 text-center text-xs fixed top-0 left-0 right-0 z-[100] flex justify-between items-center px-4">
          <span>{globalError}</span>
          <button onClick={() => setGlobalError(null)} className="p-1"><X size={12} /></button>
        </div>
      )}
      <div className="max-w-md mx-auto px-6 pt-8">
        {/* Top Bar */}
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center text-slate-600">
              <UserIcon size={16} />
            </div>
            <span className="text-xs font-bold text-slate-600">{user?.username}</span>
          </div>
          <div className="flex gap-2">
            <button 
              onClick={() => setShowPasswordModal(true)}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-all"
              title="Alterar Senha"
            >
              <Lock size={20} />
            </button>
            {user?.role === 'admin' && (
              <button 
                onClick={() => { setShowAdminModal(true); fetchUsers(); }}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-all"
                title="Gerenciar Usuários"
              >
                <Users size={20} />
              </button>
            )}
            <button 
              onClick={handleLogout}
              className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition-all"
              title="Sair"
            >
              <LogOut size={20} />
            </button>
          </div>
        </div>

        {/* Logo Section - Styled CSS version of Grupo SSI */}
        <div className="flex flex-col items-center mb-10">
          <div className="flex items-baseline gap-1">
            <span className="text-4xl font-light text-slate-800 tracking-tight">Grupo</span>
            <span className="text-6xl font-black text-slate-900 tracking-tighter">SSI</span>
          </div>
          <div className="mt-1 text-[10px] font-medium text-slate-500 uppercase tracking-[0.3em] border-t border-slate-100 pt-1 w-full text-center">
            Soluções em Facilities
          </div>
        </div>

        {/* Header Title */}
        <h1 className="text-2xl font-bold mb-8 text-slate-400 text-center uppercase tracking-widest opacity-50">Controle de Ponto</h1>

        {/* Month Selector */}
        <div className="flex items-center justify-between mb-8 px-2">
          <button onClick={handlePrevMonth} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
            <ChevronLeft size={24} className="text-slate-600" />
          </button>
          <h2 className="text-xl font-bold text-slate-700">
            {capitalizedMonth} {currentDate.getFullYear()}
          </h2>
          <button onClick={handleNextMonth} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
            <ChevronRight size={24} className="text-slate-600" />
          </button>
        </div>

        {/* Cards */}
        <div className="space-y-4 mb-6">
          {/* Saldo do Mês */}
          <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] flex items-center gap-5">
            <div className="w-12 h-12 bg-blue-50 rounded-full flex items-center justify-center">
              <Clock className="text-blue-500" size={24} />
            </div>
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Saldo do Mês</p>
              <p className="text-3xl font-bold text-emerald-500">
                {status ? formatMinutes(status.monthBankMinutes) : '0h 00m'}
              </p>
            </div>
          </div>

          {/* Saldo Acumulado */}
          <div className="bg-[#0F172A] rounded-3xl p-6 shadow-xl flex items-center gap-5">
            <div className="w-12 h-12 bg-emerald-500/10 rounded-full flex items-center justify-center">
              <TrendingUp className="text-emerald-400" size={24} />
            </div>
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Saldo Acumulado</p>
              <div className="flex items-center gap-3">
                <p className="text-3xl font-bold text-emerald-400">
                  {status ? formatMinutes(status.totalBankMinutes) : '0h 00m'}
                </p>
                <button 
                  onClick={handleRecalculateMyBank}
                  className="p-1 text-slate-500 hover:text-emerald-400 transition-all"
                  title="Recalcular Saldo"
                >
                  <RefreshCw size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-4 mb-4">
          <button 
            onClick={handleOpenLogModal}
            className="bg-[#0F172A] text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-slate-800 transition-all"
          >
            <Plus size={20} /> Lançar Dia
          </button>
          <button 
            onClick={handleOpenAdjustModal}
            className="bg-white border border-slate-200 text-slate-700 py-4 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-slate-50 transition-all"
          >
            <Settings2 size={20} /> Ajuste Manual
          </button>
        </div>

        <button 
          onClick={handleExportPDF}
          className="w-full bg-[#059669] text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 mb-8 hover:bg-emerald-700 transition-all"
        >
          <Download size={20} /> Exportar PDF
        </button>

        {/* Table Section */}
        <div className="border-t border-slate-100 pt-6">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-slate-400">
              <HistoryIcon size={18} />
              <span className="text-[11px] font-bold uppercase tracking-widest">
                Lançamentos de {monthName}
              </span>
            </div>
            <span className="text-[11px] font-bold text-slate-300 uppercase">
              {history.logs.length + history.adjustments.length} registros
            </span>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-5 text-[10px] font-bold text-slate-300 uppercase tracking-widest px-2">
              <span>Data</span>
              <span className="col-span-2">Entrada / Saída</span>
              <span>Extra</span>
              <span className="text-right">Ações</span>
            </div>

            <div className="space-y-3">
              {history.logs.map(log => (
                <div key={log.id} className="grid grid-cols-5 items-center px-2 py-1 text-sm">
                  <span className="text-slate-400 font-medium">
                    {new Date(log.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                  </span>
                  <span className="col-span-2 text-slate-600 font-bold">
                    {log.entry_time} / {log.exit_time}
                  </span>
                  <span className="text-emerald-500 font-bold">
                    {log.overtime_minutes > 0 ? formatMinutes(log.overtime_minutes) : '--'}
                  </span>
                  <span className="text-right relative">
                    <button 
                      onClick={() => setOpenMenuId(openMenuId === `log-${log.id}` ? null : `log-${log.id}`)}
                      className="text-slate-300 hover:text-slate-500 p-1"
                    >
                      <MoreVertical size={16} />
                    </button>
                    {openMenuId === `log-${log.id}` && (
                      <div 
                        className="absolute right-0 top-8 bg-white border border-slate-100 rounded-xl shadow-xl z-20 py-1 min-w-[120px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button 
                          onClick={() => startEditLog(log)}
                          className="w-full text-left px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center gap-2"
                        >
                          <Edit2 size={12} /> Editar
                        </button>
                        <button 
                          onClick={() => setShowConfirmDelete({ id: log.id, type: 'log' })}
                          className="w-full text-left px-4 py-2 text-xs font-bold text-rose-500 hover:bg-rose-50 flex items-center gap-2"
                        >
                          <Trash2 size={12} /> Excluir
                        </button>
                      </div>
                    )}
                  </span>
                </div>
              ))}

              {history.adjustments.map(adj => (
                <div key={`adj-${adj.id}`} className="grid grid-cols-5 items-center px-2 py-1 text-sm italic">
                  <span className="text-slate-400">
                    {new Date(adj.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                  </span>
                  <span className="col-span-2 text-slate-400 truncate pr-2">
                    {adj.description}
                  </span>
                  <span className={adj.minutes >= 0 ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                    {formatMinutes(adj.minutes)}
                  </span>
                  <span className="text-right relative">
                    <button 
                      onClick={() => setOpenMenuId(openMenuId === `adj-${adj.id}` ? null : `adj-${adj.id}`)}
                      className="text-slate-300 hover:text-slate-500 p-1"
                    >
                      <MoreVertical size={16} />
                    </button>
                    {openMenuId === `adj-${adj.id}` && (
                      <div 
                        className="absolute right-0 top-8 bg-white border border-slate-100 rounded-xl shadow-xl z-20 py-1 min-w-[120px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button 
                          onClick={() => startEditAdjustment(adj)}
                          className="w-full text-left px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center gap-2"
                        >
                          <Edit2 size={12} /> Editar
                        </button>
                        <button 
                          onClick={() => setShowConfirmDelete({ id: adj.id, type: 'adj' })}
                          className="w-full text-left px-4 py-2 text-xs font-bold text-rose-500 hover:bg-rose-50 flex items-center gap-2"
                        >
                          <Trash2 size={12} /> Excluir
                        </button>
                      </div>
                    )}
                  </span>
                </div>
              ))}

              {history.logs.length === 0 && history.adjustments.length === 0 && (
                <div className="py-20 text-center">
                  <p className="text-slate-300 text-sm italic">
                    Nenhum registro encontrado para este mês.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <AnimatePresence>
        {showLogModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowLogModal(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white w-full max-w-sm rounded-3xl p-8 shadow-2xl"
            >
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold">{editingLog ? 'Editar Registro' : 'Lançar Dia'}</h3>
                <button onClick={() => { setShowLogModal(false); setEditingLog(null); }} className="text-slate-400 hover:text-slate-600">
                  <X size={24} />
                </button>
              </div>
              <form onSubmit={handleLogDay} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Data</label>
                  <input type="date" value={logDate} onChange={e => setLogDate(e.target.value)} className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Entrada</label>
                    <input type="time" value={logEntry} onChange={e => setLogEntry(e.target.value)} className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Saída</label>
                    <input type="time" value={logExit} onChange={e => setLogExit(e.target.value)} className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" />
                  </div>
                </div>
                <button 
                  type="submit" 
                  disabled={isSaving}
                  className={`w-full bg-[#0F172A] text-white py-4 rounded-xl font-bold mt-4 flex items-center justify-center gap-2 transition-all ${isSaving ? 'opacity-70 cursor-not-allowed' : 'hover:bg-slate-800'}`}
                >
                  {isSaving ? (
                    <>
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Salvando...
                    </>
                  ) : 'Salvar Registro'}
                </button>
              </form>
            </motion.div>
          </div>
        )}

        {showAdjustModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => { setShowAdjustModal(false); setEditingAdjustment(null); }}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white w-full max-w-sm rounded-3xl p-8 shadow-2xl"
            >
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold">{editingAdjustment ? 'Editar Ajuste' : 'Ajuste Manual'}</h3>
                <button onClick={() => { setShowAdjustModal(false); setEditingAdjustment(null); }} className="text-slate-400 hover:text-slate-600">
                  <X size={24} />
                </button>
              </div>
              <form onSubmit={handleAdjust} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Data</label>
                  <input type="date" value={logDate} onChange={e => setLogDate(e.target.value)} className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Horas (+ ou -)</label>
                    <input 
                      type="number" 
                      value={adjHours} 
                      onChange={e => setAdjHours(e.target.value)} 
                      placeholder="0" 
                      className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" 
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Minutos</label>
                    <input 
                      type="number" 
                      value={adjMinutes} 
                      onChange={e => setAdjMinutes(e.target.value)} 
                      placeholder="0" 
                      className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" 
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Descrição</label>
                  <input type="text" value={adjDesc} onChange={e => setAdjDesc(e.target.value)} placeholder="Motivo do ajuste" className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" />
                </div>
                <button type="submit" className="w-full bg-[#0F172A] text-white py-4 rounded-xl font-bold mt-4">Confirmar Ajuste</button>
              </form>
            </motion.div>
          </div>
        )}

        {showConfirmDelete && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowConfirmDelete(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white w-full max-w-sm rounded-3xl p-8 shadow-2xl text-center"
            >
              <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 className="text-rose-500" size={32} />
              </div>
              <h3 className="text-xl font-bold mb-2">Excluir Registro?</h3>
              <p className="text-slate-500 text-sm mb-8">
                Tem certeza que deseja apagar este lançamento? Esta ação não pode ser desfeita.
              </p>
              <div className="grid grid-cols-2 gap-4">
                <button 
                  onClick={() => setShowConfirmDelete(null)}
                  className="bg-slate-100 text-slate-600 py-4 rounded-xl font-bold hover:bg-slate-200 transition-all"
                >
                  Cancelar
                </button>
                <button 
                  onClick={() => {
                    if (showConfirmDelete.type === 'log') handleDeleteLog(showConfirmDelete.id);
                    else handleDeleteAdjustment(showConfirmDelete.id);
                  }}
                  className="bg-rose-500 text-white py-4 rounded-xl font-bold hover:bg-rose-600 transition-all shadow-lg shadow-rose-500/20"
                >
                  Confirmar
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {showAdminModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowAdminModal(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white w-full max-w-lg rounded-3xl p-8 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-2">
                  <Shield className="text-slate-800" size={24} />
                  <h3 className="text-xl font-bold">Gestão de Usuários</h3>
                </div>
                <button onClick={() => setShowAdminModal(false)} className="text-slate-400 hover:text-slate-600">
                  <X size={24} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto pr-2 space-y-8">
                {/* Add User Form */}
                <div className="bg-slate-50 rounded-2xl p-6">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                    <UserPlus size={14} /> Novo Colaborador
                  </h4>
                  <form onSubmit={handleAddUser} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <input 
                        type="text" placeholder="Usuário" value={newUsername} onChange={e => setNewUsername(e.target.value)} required
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                      <input 
                        type="password" placeholder="Senha" value={newPassword} onChange={e => setNewPassword(e.target.value)} required
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                    <div className="flex gap-4">
                      <select 
                        value={newRole} onChange={e => setNewRole(e.target.value as any)}
                        className="flex-1 bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      >
                        <option value="user">Colaborador</option>
                        <option value="admin">Administrador</option>
                      </select>
                      <button type="submit" className="bg-[#0F172A] text-white px-6 rounded-xl font-bold text-sm">Adicionar</button>
                    </div>
                  </form>
                </div>

                {/* Users List */}
                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">Lista de Usuários</h4>
                  <div className="space-y-2">
                    {allUsers.map(u => (
                      <div key={u.id} className="flex items-center justify-between p-4 bg-white border border-slate-100 rounded-xl">
                        <div className="flex items-center gap-3">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${u.role === 'admin' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                            {u.role === 'admin' ? <Shield size={14} /> : <UserIcon size={14} />}
                          </div>
                          <div>
                            <p className="text-sm font-bold text-slate-800">{u.username}</p>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">{u.role === 'admin' ? 'Admin' : 'Colaborador'}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {resettingPasswordUserId === u.id ? (
                            <div className="flex items-center gap-2 bg-slate-50 p-1 rounded-lg">
                              <input 
                                type="password" 
                                placeholder="Nova senha" 
                                value={newPasswordForUser}
                                onChange={e => setNewPasswordForUser(e.target.value)}
                                className="bg-white border border-slate-200 rounded px-2 py-1 text-xs w-24 focus:outline-none"
                              />
                              <button 
                                onClick={() => handleResetUserPassword(u.id)}
                                className="bg-emerald-500 text-white p-1 rounded hover:bg-emerald-600"
                              >
                                <Edit2 size={12} />
                              </button>
                              <button 
                                onClick={() => { setResettingPasswordUserId(null); setNewPasswordForUser(''); }}
                                className="text-slate-400 p-1 hover:text-slate-600"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button 
                                onClick={() => handleRecalculateBank(u.id)}
                                className="p-2 text-slate-300 hover:text-indigo-500 transition-all"
                                title="Recalcular Saldo"
                              >
                                <Clock size={16} />
                              </button>
                              <button 
                                onClick={() => setResettingPasswordUserId(u.id)}
                                className="p-2 text-slate-300 hover:text-slate-600 transition-all"
                                title="Redefinir Senha"
                              >
                                <Lock size={16} />
                              </button>
                            </>
                          )}
                          {u.username !== user?.username && (
                            <button 
                              onClick={() => handleDeleteUser(u.id)}
                              className="p-2 text-slate-300 hover:text-rose-500 transition-all"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {showPasswordModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => { setShowPasswordModal(false); setPasswordError(''); setPasswordSuccess(''); }}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white w-full max-w-sm rounded-3xl p-8 shadow-2xl"
            >
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-2">
                  <Lock className="text-slate-800" size={24} />
                  <h3 className="text-xl font-bold">Alterar Senha</h3>
                </div>
                <button onClick={() => { setShowPasswordModal(false); setPasswordError(''); setPasswordSuccess(''); }} className="text-slate-400 hover:text-slate-600">
                  <X size={24} />
                </button>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Senha Atual</label>
                  <input 
                    type="password" 
                    value={currentPassword} 
                    onChange={e => setCurrentPassword(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Nova Senha</label>
                  <input 
                    type="password" 
                    value={newPasswordForm} 
                    onChange={e => setNewPasswordForm(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Confirmar Nova Senha</label>
                  <input 
                    type="password" 
                    value={confirmNewPassword} 
                    onChange={e => setConfirmNewPassword(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    required
                  />
                </div>
                
                {passwordError && <p className="text-rose-500 text-xs font-bold text-center">{passwordError}</p>}
                {passwordSuccess && <p className="text-emerald-500 text-xs font-bold text-center">{passwordSuccess}</p>}
                
                <button 
                  type="submit" 
                  className="w-full bg-[#0F172A] text-white py-4 rounded-xl font-bold mt-4 shadow-lg shadow-slate-900/20 hover:bg-slate-800 transition-all"
                >
                  Confirmar Alteração
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
