import { ThemeToggle, GoogleLogin, Modal, ModalActions, LogoMenuButton } from './kit';
import * as React from 'react';
import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Users, 
  Calendar, 
  Heart, 
  DollarSign, 
  LogIn, 
  Plus, 
  CheckCircle, 
  XCircle,
  TrendingUp,
  Award,
  Link as LinkIcon,
  Video,
  Upload,
  ExternalLink,
  Trash2,
  Edit2,
  GraduationCap,
  ChevronLeft,
  ChevronRight,
  Phone,
  Instagram,
  MapPin,
  X,
  ArrowLeft,
  Camera,
  Key,
  LogOut,
  LayoutDashboard,
  User as LucideUser,
  Download,
  BarChart3,
  Database,
  AlertCircle,
  PieChart,
  Clock,
  ArrowRight,
  Search,
  RefreshCw,
  ShieldCheck,
  Save
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isSameDay, addMonths, subMonths, parse } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import { supabase } from './supabase';
import { soMissoes } from './lib/setorRegional';
import { BrandLogo, WOP_LOGO_ROUND } from './brand';
import * as XLSX from 'xlsx';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  BarChart,
  Bar
} from 'recharts';
import type { User } from '@supabase/supabase-js';
import { readSsoFromUrl } from './lib/ssoUrl';
import BenfeitorSyncCard from './BenfeitorSyncCard';
import ComunhaoCard from './ComunhaoCard';
import GroupCommunionCard from './GroupCommunionCard';
import MemberCommunionHistory from './MemberCommunionHistory';
import BfGroupMembers, { type PartFilter } from './BfGroupMembers';
import { fetchBenfeitorOverview, type BfOverview, type BfOverviewGroup } from './lib/benfeitorOverview';
import { GroupStatusSelect, GroupInactiveBadge, isGroupActive, matchesGroupStatus, type GroupStatusFilter } from './GroupStatusFilter';
import { NovoConviteModal, ConvitesCargoLista, type ConviteCargo } from './ConvitesCargo';
import { UserProfile, Member, Meeting, Communion, Group, UserRole, Mission, MemberStatus, MemberType, MeetingType, AccessCode, UserAffiliation, FormativeLevel, FORMATIVE_LEVELS_CAL, FORMATIVE_LEVELS_CV } from './types';

// --- Utilities ---
// Tarefa 01: o papel de administrador vem SOMENTE de profiles.role no banco.
// A função é mantida (sempre falsa) para não alterar os pontos de uso existentes.
const checkIsAdminEmail = (_email: string | undefined | null): boolean => false;

// Dados do Google (nome e foto) vindos da conta Supabase. Só preenchem o perfil; o usuário pode trocar depois.
const getGoogleData = (u: any) => {
  const gid = u?.identities?.find((i: any) => i.provider === 'google');
  const meta = u?.user_metadata || {};
  const idData = gid?.identity_data || {};
  return {
    hasGoogle: !!gid || u?.app_metadata?.provider === 'google',
    name: String(meta.full_name || meta.name || idData.full_name || idData.name || '').trim(),
    photo: String(meta.avatar_url || meta.picture || idData.avatar_url || idData.picture || '').trim(),
  };
};
// Nome ainda "de fábrica" (vazio, genérico ou só o começo do e-mail): pode ser trocado pelo nome do Google.
const isPlaceholderName = (name: string | null | undefined, email: string | null | undefined): boolean => {
  const n = String(name || '').trim().toLowerCase();
  return !n || n === 'nome' || n === 'usuário' || n === 'usuario' || n === 'novo usuário' || n === String(email || '').split('@')[0].toLowerCase();
};

const safeToDate = (val: any): Date | null => {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'object' && val.toDate && typeof val.toDate === 'function') return val.toDate(); // Firebase

  // Se for uma string que contém uma data no formato YYYY-MM-DD
  // Pegamos apenas a parte da data para evitar problemas com fuso horário em strings ISO
  if (typeof val === 'string') {
    const dateMatch = val.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (dateMatch) {
      const [_, year, month, day] = dateMatch.map(Number);
      return new Date(year, month - 1, day);
    }
  }

  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

const formatDateToDb = (date: any): string | null => {
  if (!date) return null;
  
  // Se for uma string ISO, tenta extrair a parte da data primeiro
  if (typeof date === 'string') {
    const dateMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (dateMatch) return dateMatch[0];
  }

  const d = safeToDate(date);
  if (!d) return null;
  
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const wrapDate = (dateStr: string | null) => {
  if (!dateStr) return null;
  const d = safeToDate(dateStr);
  if (!d) return null;
  return {
    toDate: () => d,
    toMillis: () => d.getTime(),
    toISOString: () => d.toISOString(),
    seconds: Math.floor(d.getTime() / 1000),
    nanoseconds: (d.getTime() % 1000) * 1e6
  };
};

const mapMemberTypeToDb = (type: string | undefined): string => {
  const t = (type || '').toUpperCase();
  if (t === 'CV') return 'membro da comunidade';
  if (t === 'CAL') return 'postulante';
  return 'obra';
};

const mapMemberTypeFromDb = (dbType: string | undefined): MemberType => {
  if (dbType === 'membro da comunidade') return 'CV';
  if (dbType === 'postulante') return 'CAL';
  return 'obra';
};

const mapStatusToDb = (status: string | undefined): string => {
  if (status === 'flutuante') return 'oscilante';
  if (status === 'evadido') return 'ausente';
  return status || 'frequente';
};

const mapStatusFromDb = (dbStatus: string | undefined): MemberStatus => {
  if (dbStatus === 'oscilante') return 'flutuante';
  if (dbStatus === 'ausente') return 'evadido';
  return (dbStatus as MemberStatus) || 'frequente';
};

const isCommunityMember = (type: string | undefined): boolean => {
  const t = (type || '').toUpperCase();
  return ['CV', 'CAL'].includes(t);
};

const mapProfile = (data: any): UserProfile => ({
  uid: data.id,
  displayName: data.display_name,
  email: data.email,
  photoURL: data.photo_url,
  role: data.role,
  missionId: data.mission_id,
  groupId: data.group_id,
  regional: data.regional,
  birthDate: wrapDate(data.birth_date),
  phone: data.phone,
  status: data.status,
  memberType: mapMemberTypeFromDb(data.member_type),
  instagram: data.instagram,
  affiliations: data.affiliations || [],
  formativeLevel: data.formative_level,
  createdAt: wrapDate(data.created_at)
});

const formatSupabaseError = (err: any): string => {
  if (!err) return "Erro desconhecido";
  
  // Verifica se o navegador está offline
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return "Você parece estar sem conexão com a internet. Verifique sua rede e tente novamente.";
  }

  const message = err?.message || String(err);
  
  if (message.includes("Failed to fetch") || message.includes("NetworkError") || message.includes("Load failed")) {
    return "Falha de comunicação com o servidor (Supabase). Isso pode ser causado por instabilidade na sua internet, bloqueio de firewall/VPN ou o servidor estar temporariamente inacessível.";
  }
  if (message.includes("JWT expired")) {
    return "Sua sessão expirou. Por favor, faça login novamente.";
  }
  if (message.includes("insufficient permissions") || message.includes("policy")) {
    return "Você não tem permissão para realizar esta operação. Verifique as regras de RLS no Supabase.";
  }
  if (message.includes("P0001") || message.includes("check constraint")) {
    return "Dados inválidos enviados para o servidor. Verifique os campos preenchidos.";
  }
  
  return message;
};

// --- Components ---

const DraggableScrollContainer = ({ children, className = "" }: { children: React.ReactNode, className?: string }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const onMouseDown = (e: React.MouseEvent) => {
    // Only drag with left click and when not clicking a button or input
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('select') || target.closest('a')) return;

    if (!containerRef.current) return;
    setIsDragging(true);
    setStartX(e.pageX - containerRef.current.offsetLeft);
    setScrollLeft(containerRef.current.scrollLeft);
    containerRef.current.style.cursor = 'grabbing';
    containerRef.current.style.userSelect = 'none';
  };

  const onMouseLeave = () => {
    setIsDragging(false);
    if (containerRef.current) {
      containerRef.current.style.cursor = 'grab';
      containerRef.current.style.userSelect = 'auto';
    }
  };

  const onMouseUp = () => {
    setIsDragging(false);
    if (containerRef.current) {
      containerRef.current.style.cursor = 'grab';
      containerRef.current.style.userSelect = 'auto';
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !containerRef.current) return;
    e.preventDefault();
    const x = e.pageX - containerRef.current.offsetLeft;
    const walk = (x - startX) * 1.5;
    
    // Threshold to distinguish between click and drag
    if (Math.abs(walk) > 5) {
      containerRef.current.scrollLeft = scrollLeft - walk;
    }
  };

  return (
    <div
      ref={containerRef}
      onMouseDown={onMouseDown}
      onMouseLeave={onMouseLeave}
      onMouseUp={onMouseUp}
      onMouseMove={onMouseMove}
      className={`overflow-x-auto cursor-grab scrollbar-thin scrollbar-thumb-gray-200 scrollbar-track-transparent ${className}`}
    >
      {children}
    </div>
  );
};

const ErrorOverlay = ({ error, reset }: { error: string, reset: () => void }) => (
  <Modal
    open
    onClose={reset}
    title="Ops! Algo deu errado"
    footer={<button type="button" className="sh-btn sh-btn-danger" onClick={reset}>Fechar</button>}
  >
    <div className="text-center">
      <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
      <p className="text-gray-600">{error}</p>
    </div>
  </Modal>
);

const Navbar = ({ user, onLogout, onProfileClick, onMenuClick, menuOpen }: { 
  user: UserProfile, 
  onLogout: () => void, 
  onProfileClick: () => void,
  onMenuClick: () => void,
  menuOpen?: boolean
}) => (
  <nav className="bg-white/80 backdrop-blur-md border-b border-gray-100 px-6 py-4 flex items-center justify-between sticky top-0 z-40">
    <div className="flex items-center gap-3">
      {/* Celular: a logo abre a gaveta. Computador: a barra lateral é fixa, a logo só identifica. */}
      <div className="md:hidden">
        <LogoMenuButton
          src={WOP_LOGO_ROUND}
          alt="WOP Sh"
          label="Abrir menu do WOP Sh"
          expanded={menuOpen}
          onClick={onMenuClick}
        />
      </div>
      <img
        src={WOP_LOGO_ROUND}
        alt="WOP Sh"
        draggable={false}
        className="hidden md:block w-11 h-11 rounded-full shrink-0"
      />
      <div className="hidden sm:block">
        <h1 className="text-2xl font-black text-gray-900 tracking-tighter">WOP Sh</h1>
        <p className="text-[10px] font-black text-indigo-600 uppercase tracking-[0.2em] -mt-1">Way of Peace</p>
      </div>
    </div>
    <div className="flex items-center gap-4">
      <div className="text-right hidden md:block">
        <p className="text-sm font-black text-gray-900 leading-none mb-1">{user.displayName}</p>
        <p className="text-[10px] font-black text-indigo-400 uppercase tracking-widest">{getRoleLabel(user.role)}</p>
      </div>
      <button 
        onClick={onProfileClick}
        className="relative group p-0.5 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-500 hover:shadow-lg transition-all"
      >
        <img 
          src={user.photoURL || `https://ui-avatars.com/api/?name=${user.displayName}`} 
          alt="Avatar" referrerPolicy="no-referrer" 
          className="w-10 h-10 rounded-full border-2 border-white object-cover"
        />
      </button>
      <ThemeToggle variant="cycle" />
      <button 
        onClick={onLogout}
        className="p-2.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-2xl transition-all"
        title="Sair"
      >
        <LogOut className="w-5 h-5" />
      </button>
    </div>
  </nav>
);

const Sidebar = ({ activeTab, setActiveTab, role, isOpen, onClose }: { 
  activeTab: string, 
  setActiveTab: (tab: string) => void, 
  role: UserRole,
  isOpen: boolean,
  onClose: () => void
}) => {
  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'pastor', 'coordinator', 'formador', 'ministry_coordinator', 'nucleo', 'regional_coordinator'] },
    { id: 'calendar', label: 'Calendário', icon: Calendar, roles: ['admin', 'pastor', 'member', 'coordinator', 'formador', 'ministry_coordinator', 'nucleo', 'regional_coordinator'] },
    { id: 'members', label: 'Membros', icon: Users, roles: ['admin', 'pastor', 'formador', 'coordinator', 'ministry_coordinator', 'nucleo', 'regional_coordinator'] },
    { id: 'communion', label: 'Comunhão', icon: Heart, roles: ['admin', 'pastor', 'coordinator', 'formador', 'regional_coordinator'] },
    { id: 'groups', label: 'Grupos', icon: Award, roles: ['admin', 'pastor', 'coordinator', 'formador', 'ministry_coordinator', 'nucleo', 'regional_coordinator'] },
    { id: 'missions', label: 'Missões', icon: MapPin, roles: ['admin', 'coordinator', 'regional_coordinator'] },
    { id: 'users', label: 'Usuários', icon: Users, roles: ['admin', 'coordinator', 'regional_coordinator'] },
    { id: 'codes', label: 'Códigos', icon: Key, roles: ['admin', 'coordinator', 'regional_coordinator'] },
    { id: 'profile', label: 'Meu Perfil', icon: LucideUser, roles: ['admin', 'pastor', 'member', 'coordinator', 'formador', 'ministry_coordinator', 'nucleo', 'regional_coordinator'] },
  ];

  const filteredItems = menuItems.filter(item => item.roles.includes(role));

  const SidebarContent = () => (
    <div className="flex flex-col p-6 gap-1.5">
      {filteredItems.map((item) => (
        <button
          key={item.id}
          onClick={() => {
            setActiveTab(item.id);
            onClose();
          }}
          className={`flex items-center gap-3 px-4 py-3 rounded-2xl transition-all group ${
            activeTab === item.id 
              ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-100 font-black' 
              : 'text-gray-400 hover:bg-gray-50 hover:text-gray-900'
          }`}
        >
          <item.icon className={`w-5 h-5 transition-transform group-hover:scale-110 ${activeTab === item.id ? 'text-white' : 'text-gray-400'}`} />
          <span className="text-xs font-black uppercase tracking-widest">{item.label}</span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="w-72 bg-white border-r border-gray-100 h-[calc(100vh-73px)] hidden md:flex flex-col">
        <SidebarContent />
      </aside>

      {/* Mobile Sidebar */}
      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onClose}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden"
            />
            <motion.aside 
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              className="fixed left-0 top-0 bottom-0 w-72 bg-white z-50 md:hidden shadow-2xl rounded-r-[3rem]"
            >
              <div className="p-8 border-b border-gray-100 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <img src={WOP_LOGO_ROUND} alt="WOP Sh" draggable={false} className="w-10 h-10 rounded-full shrink-0" />
                  <h1 className="text-xl font-black text-gray-900 tracking-tighter">WOP Sh</h1>
                </div>
                <button onClick={onClose} className="p-2 text-gray-400 hover:bg-gray-50 rounded-full transition-all">
                  <X className="w-6 h-6" />
                </button>
              </div>
              <SidebarContent />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
};

// --- Main App ---


const sanitizeData = (data: any): any => {
  if (data === null || data === undefined) return data;
  if (typeof data !== 'object') return data;
  if (data instanceof Date) return data.toISOString();
  
  if (Array.isArray(data)) {
    return data.map(sanitizeData).filter(i => i !== undefined);
  }

  const sanitized: any = {};
  Object.keys(data).forEach(key => {
    const value = sanitizeData(data[key]);
    if (value !== undefined) {
      sanitized[key] = value;
    }
  });
  return sanitized;
};

const getRoleLabel = (role: UserRole) => {
  switch (role) {
    case 'admin': return 'Administrador';
    case 'regional_coordinator': return 'Coordenador Regional';
    case 'coordinator': return 'Coordenador de Missão';
    case 'ministry_coordinator': return 'Coordenador de Ministério';
    case 'pastor': return 'Pastor de Grupo';
    case 'nucleo': return 'Núcleo';
    case 'formador': return 'Formador';
    case 'member': return 'Membro';
    default: return role;
  }
};


export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showResend, setShowResend] = useState(false);
  const [resendEmail, setResendEmail] = useState('');
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [refreshId, setRefreshId] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [profileFormData, setProfileFormData] = useState<Partial<UserProfile>>({});
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);

  const handleSaveProfile = async () => {
    if (!userProfile) return;
    setIsUpdatingProfile(true);
    try {
      const dbType = mapMemberTypeToDb(profileFormData.memberType as string);
      const birthDateStr = formatDateToDb(profileFormData.birthDate);
      const formativeLevelFinal = profileFormData.formativeLevel || null;

      const targetMission = missions.find(m => m.id === profileFormData.missionId);
      const regional = targetMission?.regional || (userProfile as any).regional || null;

      const updateData = {
        display_name: profileFormData.displayName,
        photo_url: profileFormData.photoURL,
        phone: profileFormData.phone,
        birth_date: birthDateStr,
        formative_level: formativeLevelFinal,
        mission_id: profileFormData.missionId || null,
        group_id: profileFormData.groupId || null,
        regional
      };

      const { error: pError } = await supabase.from('profiles').update(updateData).eq('id', userProfile.uid);
      if (pError) throw pError;

      // Lógica para preservar CV/CAL na tabela members
      const { data: currentMember } = await supabase.from('members').select('type').eq('id', userProfile.uid).maybeSingle();
      const savedTypeInDb = currentMember ? mapMemberTypeFromDb(currentMember.type) : 'obra';
      const newTypeFromProfile = profileFormData.memberType || 'obra';
      
      let finalMemberType = newTypeFromProfile;
      if (newTypeFromProfile === 'obra' && (savedTypeInDb === 'CV' || savedTypeInDb === 'CAL')) {
        finalMemberType = savedTypeInDb;
      }

      const { error: mError } = await supabase.from('members').upsert({
        id: userProfile.uid,
        name: profileFormData.displayName,
        phone: profileFormData.phone,
        photo_url: profileFormData.photoURL || null,
        birth_date: birthDateStr,
        type: mapMemberTypeToDb(finalMemberType),
        status: mapStatusToDb(profileFormData.status),
        formative_level: formativeLevelFinal,
        instagram: profileFormData.instagram || null,
        mission_id: profileFormData.missionId || null,
        group_id: profileFormData.groupId || null,
        regional
      }, { onConflict: 'id' });
      
      if (mError) console.warn("Erro ao sincronizar com membros:", mError);
      
      setUserProfile(prev => prev ? mapProfile({
        ...prev,
        id: prev.uid,
        display_name: profileFormData.displayName,
        photo_url: profileFormData.photoURL,
        phone: profileFormData.phone,
        birth_date: birthDateStr,
        member_type: mapMemberTypeToDb(finalMemberType),
        formative_level: formativeLevelFinal,
        mission_id: profileFormData.missionId || null,
        group_id: profileFormData.groupId || null,
        status: profileFormData.status || 'frequente',
        instagram: profileFormData.instagram || null
      }) : null);
      setSuccessMessage("Perfil atualizado com sucesso!");
    } catch (err: any) {
      console.error("Profile update error:", err);
      setError("Erro ao atualizar perfil.");
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  useEffect(() => {
    if (successMessage) {
      const timer = setTimeout(() => setSuccessMessage(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [successMessage]);

  const refreshData = () => setRefreshId(prev => prev + 1);

  const isProfileIncomplete = (p: UserProfile | null) => {
    if (!p) return false;
    if (checkIsAdminEmail(p.email)) return false; 
    if (p.role === 'admin') return false; 
    return !p.displayName || p.displayName === 'Nome' || p.displayName === 'Usuário';
  };

  const handleUpdateProfile = async (data: any) => {
    if (!user) return;
    setIsLoggingIn(true);
    try {
      const targetMission = missions.find(m => m.id === data.missionId);
      const regional = targetMission?.regional || '';

      const dbBirthDate = formatDateToDb(data.birthDate);
      const dbType = mapMemberTypeToDb(data.memberType);
      const formativeLevelFinal = data.formativeLevel || null;

      const updatePayload: any = {
        display_name: data.displayName,
        birth_date: dbBirthDate,
        photo_url: data.photoURL,
        phone: data.phone,
        mission_id: data.missionId || null,
        regional,
        formative_level: formativeLevelFinal
      };

      const { error: profileError } = await supabase.from('profiles').update(updatePayload).eq('id', user.id);

      if (profileError) throw profileError;

      // Force update local state immediately
      setUserProfile(prev => prev ? { 
        ...prev, 
        ...mapProfile({ 
          ...updatePayload, 
          id: user.id, 
          email: user.email, 
          role: prev.role, 
          affiliations: prev.affiliations, 
          created_at: (prev as any).createdAt?.toISOString?.() || prev.createdAt,
          member_type: mapMemberTypeToDb(finalMemberType),
          status: mapStatusToDb(data.status),
          instagram: data.instagram || null
        }),
        formativeLevel: formativeLevelFinal,
        memberType: mapMemberTypeFromDb(mapMemberTypeToDb(finalMemberType)),
        status: data.status
      } : null);

      // Lógica para preservar CV/CAL na tabela members
      const { data: currentMember } = await supabase.from('members').select('type').eq('id', user.id).maybeSingle();
      const savedTypeInDb = currentMember ? mapMemberTypeFromDb(currentMember.type) : 'obra';
      const newTypeFromProfile = data.memberType || 'obra';
      
      let finalMemberType = newTypeFromProfile;
      if (newTypeFromProfile === 'obra' && (savedTypeInDb === 'CV' || savedTypeInDb === 'CAL')) {
        finalMemberType = savedTypeInDb;
      }

      // Sync with members table
      const { error: memberError } = await supabase.from('members').upsert({
        id: user.id,
        name: data.displayName,
        birth_date: dbBirthDate,
        phone: data.phone,
        photo_url: data.photoURL || null,
        mission_id: data.missionId || null,
        status: mapStatusToDb(data.status),
        type: mapMemberTypeToDb(finalMemberType),
        instagram: data.instagram || null,
        formative_level: formativeLevelFinal,
        group_id: data.groupId || (userProfile && userProfile.groupId) || null,
        regional: regional || null
      }, { onConflict: 'id' });

      if (memberError) console.error("Erro ao sincronizar com tabela de membros:", memberError);

      setSuccessMessage("Perfil atualizado com sucesso!");
      refreshData();
    } catch (err: any) {
      console.error("Profile update error:", err);
      setError("Erro ao atualizar perfil: " + formatSupabaseError(err));
    } finally {
      setIsLoggingIn(false);
    }
  };

  // --- Data Fetching Functions ---
  const fetchGroups = async () => {
    if (!userProfile?.uid) return;
    let query = supabase.from('groups').select('*');
    
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      console.error("Groups fetch error:", error);
      setError("Erro ao carregar grupos: " + formatSupabaseError(error));
    } else if (data) {
      let filtered = data;
      if (userProfile.role === 'coordinator' && userProfile.missionId) {
        filtered = data.filter(g => g.mission_id === userProfile.missionId);
      } else if (userProfile.role !== 'admin' && userProfile.role !== 'regional_coordinator') {
        const myGroupIds = (userProfile.affiliations || []).map(a => a.groupId).filter(Boolean);
        filtered = data.filter(g => myGroupIds.includes(g.id));
      }
      setAllGroups(filtered.map(g => ({ 
        ...g, 
        missionId: g.mission_id, 
        leaderId: g.leader_id, 
        joinCode: g.join_code,
        isActive: g.is_active !== false,
        endedAt: g.ended_at,
        createdAt: g.created_at 
      })));
    }
  };

  const fetchMissions = async () => {
    if (!userProfile?.uid) return;
    let query = supabase.from('missions').select('*');
    if (userProfile.role === 'regional_coordinator' && userProfile.regional) {
      query = query.eq('regional', userProfile.regional);
    }
    
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      console.error("Missions fetch error:", error);
      setError("Erro ao carregar missões: " + formatSupabaseError(error));
    } else if (data) {
      setMissions(data.map(m => ({ ...m, createdAt: m.created_at, coordinatorId: m.coordinator_id })));
    }
  };

  const fetchMembers = async () => {
    if (!userProfile?.uid) return;
    let query = supabase.from('members').select('*');
    
    const { data, error } = await query.order('name', { ascending: true });
    if (error) {
      console.error("Members fetch error:", error);
      setError("Erro ao carregar membros: " + formatSupabaseError(error));
    }
    else if (data) setMembers(data.map((m: any) => ({ 
      ...m, 
      photoURL: m.photo_url || null,
      type: mapMemberTypeFromDb(m.type),
      status: mapStatusFromDb(m.status),
      groupId: m.group_id, 
      missionId: m.mission_id, 
      ministryId: m.ministry_id, 
      formativeLevel: m.formative_level,
      birthDate: wrapDate(m.birth_date), 
      joinedAt: wrapDate(m.joined_at),
      leftAt: wrapDate(m.left_at)
    })));
  };

  const fetchMeetings = async () => {
    if (!userProfile?.uid) return;
    let query = supabase.from('meetings').select('*');
    
    const { data, error } = await query.order('date', { ascending: false });
    if (error) {
      console.error("Meetings fetch error:", error);
      setError("Erro ao carregar reuniões: " + formatSupabaseError(error));
    }
    else if (data) setMeetings(data.map(m => ({ 
      ...m, 
      date: wrapDate(m.date), 
      groupId: m.group_id, 
      missionId: m.mission_id, 
      ministryId: m.ministry_id, 
      preacherId: m.preacher_id,
      videoUrls: m.video_urls || []
    })));
  };

  const fetchCommunions = async () => {
    if (!userProfile?.uid) return;
    let query = supabase.from('communions').select('*');
    
    const { data, error } = await query.order('date', { ascending: false });
    if (error) {
      console.error("Communions fetch error:", error);
      setError("Erro ao carregar comunhões: " + formatSupabaseError(error));
    }
    else if (data) setCommunions(data.map(c => ({ ...c, date: wrapDate(c.date), memberId: c.member_id, groupId: c.group_id, missionId: c.mission_id, ministryId: c.ministry_id })));
  };

  const fetchUsers = async () => {
    if (!userProfile?.uid) return;
    let query = supabase.from('profiles').select('*');
    if (userProfile.role === 'coordinator' && userProfile.missionId) {
      query = query.eq('mission_id', userProfile.missionId);
    } else if (userProfile.role === 'regional_coordinator' && userProfile.regional) {
      query = query.eq('regional', userProfile.regional);
    }
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      console.error("Users fetch error:", error);
      setError("Erro ao carregar usuários: " + formatSupabaseError(error));
    }
    else if (data) setAllUsers(data.map(u => mapProfile(u)));
  };

  const fetchCodes = async () => {
    if (!userProfile?.uid) return;
    let query = supabase.from('access_codes').select('*');
    if (userProfile.role === 'coordinator' && userProfile.missionId) {
      query = query.eq('mission_id', userProfile.missionId);
    }
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      console.error("Codes fetch error:", error);
      setError("Erro ao carregar códigos de acesso: " + formatSupabaseError(error));
    }
    else if (data) setAccessCodes(data.map(c => ({ ...c, missionId: c.mission_id, groupId: c.group_id, usedBy: c.used_by, maxUses: c.max_uses })));
  };
  const [accessCodes, setAccessCodes] = useState<AccessCode[]>([]);
  const [convites, setConvites] = useState<ConviteCargo[]>([]);
  const fetchConvites = async () => {
    if (!userProfile?.uid) return;
    const { data, error } = await supabase.rpc('wop_conv_listar_visiveis');
    if (error) { console.error('Convites fetch error:', error); return; }
    setConvites((data || []) as ConviteCargo[]);
  };
  const handleRevogarConvite = async (id: string) => {
    if (!window.confirm('Revogar este código? Ele deixa de funcionar na hora.')) return;
    const { error } = await supabase.rpc('wop_conv_revogar', { p_id: id });
    if (error) { setError('Erro ao revogar código: ' + error.message); return; }
    fetchConvites();
  };
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  
  // Sync profileFormData with userProfile whenever the profile tab becomes active
  useEffect(() => {
    if (activeTab === 'profile' && userProfile) {
      setProfileFormData({
        displayName: userProfile.displayName || '',
        photoURL: userProfile.photoURL || '',
        phone: userProfile.phone || '',
        birthDate: userProfile.birthDate ? formatDateToDb(userProfile.birthDate) : null,
        instagram: userProfile.instagram || '',
        memberType: userProfile.memberType || 'obra',
        formativeLevel: userProfile.formativeLevel || '',
        missionId: userProfile.missionId || '',
        groupId: userProfile.groupId || '',
        status: userProfile.status || 'frequente'
      });
    }
  }, [activeTab, userProfile]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<string | null>(null);
  const [pendingJoin, setPendingJoin] = useState<{ group: Group, codeData?: AccessCode } | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [editingItem, setEditingItem] = useState<any>(null);
  const [communionMissionFilter, setCommunionMissionFilter] = useState<string>('all');
  const [communionGroupFilter, setCommunionGroupFilter] = useState<string | null>(null);
  const [groupsMissionFilter, setGroupsMissionFilter] = useState<string>('all');
  const [selectedGroupForDashboard, setSelectedGroupForDashboard] = useState<Group | null>(null);

  const [members, setMembers] = useState<Member[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [communions, setCommunions] = useState<Communion[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allGroups, setAllGroups] = useState<Group[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  // Conselho Regional não é missão: fica fora das listas e seletores de missão (ver lib/setorRegional).
  const missionsView = useMemo(() => soMissoes(missions), [missions]);

  // 1. Popup close listener
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('force') === 'true') {
      setIsAuthReady(true);
    }
    const hasAuthData = url.hash.includes('access_token') || url.searchParams.has('code');
    
    // SÓ fecha se for explicitamente a janela de popup aberta pelo app
    if (window.name === 'supabase_auth' && window.opener && hasAuthData) {
      window.opener.postMessage('auth_complete', window.location.origin); // só a própria origem
      window.close();
    }
  }, []);

  // 2. Safety timeout for initial auth ready
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!isAuthReady) {
        console.log("Forçando isAuthReady por timeout de segurança (3s)");
        setIsAuthReady(true);
      }
    }, 3000);
    return () => clearTimeout(timer);
  }, [isAuthReady]);

  // 3. Safety timeout for profile loading
  useEffect(() => {
    if (user && !userProfile) {
      const timer = setTimeout(() => {
        if (!userProfile && user) {
          console.warn("Forçando perfil temporário por timeout");
          setUserProfile({
            uid: user.id,
            displayName: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Usuário',
            email: user.email!,
            role: checkIsAdminEmail(user.email) ? 'admin' : 'member',
            missionId: undefined,
            groupId: undefined,
            affiliations: [],
            photoURL: user.user_metadata?.avatar_url || null,
            createdAt: wrapDate(new Date().toISOString())
          });
        }
      }, 8000);
      return () => clearTimeout(timer);
    }
  }, [user, userProfile]);

  // 4. Principal Auth Listener
  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return; // ignora outras origens
      if (event.data === 'auth_complete') {
        supabase.auth.getSession().then(({ data: { session }, error }) => {
          if (error) {
            console.error("Erro ao obter sessão após login:", error);
            handleAuthChange(null);
          } else {
            handleAuthChange(session?.user || null);
          }
        }).catch(err => {
          console.error("Erro na promise de getSession:", err);
          handleAuthChange(null);
        });
      }
    };
    window.addEventListener('message', handleMessage);

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (event.reason?.message?.includes("Failed to fetch") || event.reason?.message?.includes("NetworkError")) {
        setError("Erro de rede detectado: " + formatSupabaseError(event.reason));
      }
    };
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    const handleAuthChange = async (sbUser: any) => {
      try {
        setUser(sbUser);
        if (unsubscribeProfile) {
          unsubscribeProfile();
          unsubscribeProfile = null;
        }

        if (sbUser) {
          const isAdminEmail = checkIsAdminEmail(sbUser.email);
          const profileSubscription = supabase
            .channel(`profile_realtime_${sbUser.id}_${Date.now()}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${sbUser.id}` }, async (payload) => {
              if (payload.new) {
                const profile = mapProfile(payload.new);
                if (isAdminEmail) profile.role = 'admin';
                setUserProfile(profile);
              }
            })
            .subscribe();

          unsubscribeProfile = () => supabase.removeChannel(profileSubscription);

          const { data: profileSnap, error: profileError } = await supabase.from('profiles').select('*').eq('id', sbUser.id).single();

          if (profileError) {
            if (profileError.code === 'PGRST116') {
              const newProfileData = {
                id: sbUser.id,
                display_name: getGoogleData(sbUser).name || sbUser.user_metadata?.full_name || sbUser.email?.split('@')[0] || 'Novo Usuário',
                email: sbUser.email!,
                photo_url: getGoogleData(sbUser).photo || sbUser.user_metadata?.avatar_url || null,
                role: isAdminEmail ? 'admin' : 'member',
                created_at: new Date().toISOString()
              };
              
              const { error: insertError } = await supabase.from('profiles').upsert([newProfileData]);
              if (insertError) {
                console.error("Erro ao criar perfil inicial:", insertError);
                setError("Erro ao criar perfil no banco de dados. Verifique sua conexão.");
              } else {
                // Sincronizar também como membro básico
                await supabase.from('members').upsert([{
                  id: sbUser.id,
                  name: newProfileData.display_name,
                  display_name: newProfileData.display_name,
                  phone: null,
                  mission_id: null,
                  status: 'frequente',
                  type: 'obra',
                  updated_at: new Date().toISOString()
                }]);
                setUserProfile(mapProfile(newProfileData));
              }
            } else {
              console.error("Erro ao buscar perfil:", profileError);
              const profile = {
                uid: sbUser.id,
                displayName: sbUser.user_metadata?.full_name || 'Usuário',
                email: sbUser.email!,
                role: isAdminEmail ? 'admin' : 'member',
                missionId: undefined,
                groupId: undefined,
                affiliations: [],
                photoURL: sbUser.user_metadata?.avatar_url || null,
                createdAt: wrapDate(new Date().toISOString())
              } as UserProfile;
              setUserProfile(profile);
            }
          } else if (profileSnap) {
            // Login com Google: completa só o que estiver vazio. O que o usuário já definiu não é sobrescrito.
            const g = getGoogleData(sbUser);
            if (g.hasGoogle) {
              const patch: any = {};
              if (g.photo && !profileSnap.photo_url) patch.photo_url = g.photo;
              if (g.name && isPlaceholderName(profileSnap.display_name, profileSnap.email || sbUser.email)) patch.display_name = g.name;
              if (Object.keys(patch).length > 0) {
                const { error: gErr } = await supabase.from('profiles').update(patch).eq('id', sbUser.id);
                if (!gErr) {
                  Object.assign(profileSnap, patch);
                  const memberPatch: any = {};
                  if (patch.photo_url) memberPatch.photo_url = patch.photo_url;
                  if (patch.display_name) { memberPatch.name = patch.display_name; memberPatch.display_name = patch.display_name; }
                  await supabase.from('members').update(memberPatch).eq('id', sbUser.id);
                }
              }
            }
            const profile = mapProfile(profileSnap);
            if (isAdminEmail) profile.role = 'admin';
            setUserProfile(profile);
            if (profile.groupId) {
              const { data: groupData } = await supabase.from('groups').select('*').eq('id', profile.groupId).single();
              if (groupData) setGroup({ ...groupData, missionId: groupData.mission_id, leaderId: groupData.leader_id, createdAt: groupData.created_at });
            }
          }
        } else {
          setUserProfile(null);
          setGroup(null);
        }
      } catch (err) {
        console.error("Auth process error:", err);
      } finally {
        setIsAuthReady(true);
      }
    };

    const setupAuth = async () => {
      try {
        // SSO/OAuth: tokens só são aceitos no fragmento (#). Token na query string (?)
        // é ignorado e removido da URL (Tarefa 11). A URL é limpa antes de qualquer chamada de rede.
        const sso = readSsoFromUrl(window.location.href);
        if (sso.cleanHref) {
          window.history.replaceState(window.history.state, document.title, sso.cleanHref);
          if (sso.ignoredQueryTokens) console.warn("Token na query string ignorado e removido da URL.");
        }
        const accessToken = sso.access_token;
        const refreshToken = sso.refresh_token;

        if (accessToken && refreshToken) {
          console.log("SSO detectado na URL. Tentando autenticar...");
          const { data, error: ssoError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken
          });

          if (!ssoError && data?.session) {
            console.log("SSO autenticado com sucesso!");
            await handleAuthChange(data.session.user);
            const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
              console.log("Auth Event (SSO):", event);
              await handleAuthChange(session?.user || null);
            });
            return subscription;
          } else {
            console.error("Falha na autenticação SSO:", ssoError);
          }
        }

        const { data: { session }, error } = await supabase.auth.getSession();
        
        if (error) {
          console.error("Erro ao obter sessão inicial:", error);
          // Se o token de atualização for inválido ou não encontrado, limpamos tudo
          if (error.message?.includes("Refresh Token Not Found") || error.message?.includes("Invalid Refresh Token")) {
            await supabase.auth.signOut().catch(() => {});
          }
          await handleAuthChange(null);
        } else {
          await handleAuthChange(session?.user || null);
        }

        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
          console.log("Auth Event:", event);
          await handleAuthChange(session?.user || null);
        });
        return subscription;
      } catch (err: any) {
        console.error("Erro crítico no setupAuth:", err);
        if (err.message?.includes("Refresh Token Not Found") || err.message?.includes("Invalid Refresh Token")) {
          await supabase.auth.signOut().catch(() => {});
        }
        await handleAuthChange(null);
        return { unsubscribe: () => {} } as any;
      }
    };

    const authSubPromise = setupAuth();

    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      authSubPromise.then(sub => sub.unsubscribe());
      if (unsubscribeProfile) unsubscribeProfile();
    };
  }, []);

  // Tab redirection for members
  useEffect(() => {
    if (userProfile?.role === 'member' && activeTab === 'dashboard') {
      setActiveTab('calendar');
    }
  }, [userProfile?.role, activeTab]);

  // Connection Test
  useEffect(() => {
    async function testSupabaseConnection() {
      if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) return;
      try {
        const { error: sbError } = await supabase.from('test_connection').select('*').limit(1);
        if (sbError && sbError.code !== 'PGRST116' && !sbError.message.includes('does not exist')) {
          console.warn("Supabase connection issue:", sbError);
        }
      } catch (err) {
        console.warn("Supabase test err:", err);
      }
    }

    testSupabaseConnection();
  }, []);

  // Base Data Listeners (Missions and Groups)
  useEffect(() => {
    if (!userProfile?.uid) return;

    fetchGroups();
    fetchMissions();

    const groupsChannel = supabase.channel('groups_all').on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, fetchGroups).subscribe();
    const missionsChannel = supabase.channel('missions_all').on('postgres_changes', { event: '*', schema: 'public', table: 'missions' }, fetchMissions).subscribe();

    return () => {
      supabase.removeChannel(groupsChannel);
      supabase.removeChannel(missionsChannel);
    };
  }, [userProfile?.uid, userProfile?.role, userProfile?.missionId, userProfile?.regional, userProfile?.affiliations, refreshId]);

  // Operational Data Listeners (Members, Meetings, Communions)
  useEffect(() => {
    if (!userProfile?.uid) return;

    fetchMembers();
    fetchMeetings();
    fetchCommunions();

    const subs = [
      supabase.channel('members_all').on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, fetchMembers).subscribe(),
      supabase.channel('meetings_all').on('postgres_changes', { event: '*', schema: 'public', table: 'meetings' }, fetchMeetings).subscribe(),
      supabase.channel('communions_all').on('postgres_changes', { event: '*', schema: 'public', table: 'communions' }, fetchCommunions).subscribe()
    ];

    return () => subs.forEach(s => supabase.removeChannel(s));
  }, [userProfile?.uid, userProfile?.role, userProfile?.missionId, userProfile?.regional, refreshId]);

  // Admin/Coordinator Listeners
  useEffect(() => {
    if (!userProfile?.uid) return;
    if (userProfile?.role !== 'admin' && userProfile?.role !== 'coordinator' && userProfile?.role !== 'regional_coordinator') return;

    fetchUsers();
    fetchCodes();
    fetchConvites();

    const usersSub = supabase.channel(`users_all_${Date.now()}`).on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, fetchUsers).subscribe();
    const codesSub = supabase.channel(`codes_all_${Date.now()}`).on('postgres_changes', { event: '*', schema: 'public', table: 'access_codes' }, fetchCodes).subscribe();

    return () => {
      supabase.removeChannel(usersSub);
      supabase.removeChannel(codesSub);
    };
  }, [userProfile?.uid, userProfile?.role, userProfile?.missionId, userProfile?.regional, refreshId]);

  useEffect(() => {
    if (userProfile && (!profileFormData.displayName && !profileFormData.email)) {
      setProfileFormData({
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        phone: userProfile.phone,
        birthDate: userProfile.birthDate,
        memberType: userProfile.memberType,
        formativeLevel: userProfile.formativeLevel,
        instagram: userProfile.instagram,
        status: userProfile.status
      });
    }
  }, [userProfile]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
          queryParams: {
            prompt: 'select_account',
            access_type: 'offline',
          }
        }
      });

      if (error) throw error;
    } catch (err: any) {
      console.error("Login error:", err);
      setError("Erro ao autenticar com Google: " + formatSupabaseError(err));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleEmailLogin = async (email: string, pass: string, isRegister: boolean, name?: string) => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    setError(null);
    setSuccessMessage(null);

    try {
      if (isRegister) {
        const { data, error } = await supabase.auth.signUp({ 
          email, 
          password: pass,
          options: {
            data: {
              full_name: name
            }
          }
        });
        if (error) throw error;
        
        if (data.user) {
          if (!data.session) {
            setSuccessMessage("Cadastro realizado com sucesso! Verifique sua caixa de entrada e SPAM para confirmar seu e-mail.");
            setAuthMode('login');
          } else {
            setSuccessMessage("Bem-vindo! Sua conta foi criada com sucesso.");
            // O onAuthStateChange cuidará do redirecionamento automático
          }
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
        if (error) {
          if (error.message.includes("Email not confirmed")) {
            setResendEmail(email);
            setShowResend(true);
            throw new Error("Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada ou SPAM.");
          }
          throw error;
        }
      }
    } catch (err: any) {
      console.error("Email auth error:", err);
      let msg = err?.message || (typeof err === 'string' ? err : JSON.stringify(err));
      
      if (msg.includes("security purposes") || msg.includes("only request this after")) {
        msg = "Para sua segurança, aguarde alguns segundos antes de tentar novamente.";
      } else if (msg.includes("Invalid login credentials") || msg.includes("Invalid credentials") || msg.includes("invalid_grant")) {
        msg = "E-mail ou senha incorretos. Verifique suas credenciais e tente novamente.";
      } else if (msg.includes("User already registered")) {
        msg = "Este e-mail já está cadastrado. Tente fazer login em vez de criar uma conta.";
        setAuthMode('login');
      } else if (msg.includes("Password is too short")) {
        msg = "A senha deve ter pelo menos 6 caracteres.";
      } else if (msg.includes("Signup is disabled")) {
        msg = "O cadastro de novos usuários está temporariamente desativado.";
      }
      
      setError(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleMagicLink = async (email: string) => {
    if (!email || isLoggingIn) return;
    setIsLoggingIn(true);
    setError(null);
    try {
      const { error } = await supabase.auth.signInWithOtp({ 
        email,
        options: {
          emailRedirectTo: window.location.origin
        }
      });
      if (error) throw error;
      setSuccessMessage("Link de acesso enviado! Verifique seu e-mail (e a pasta de SPAM). Clique no link para entrar direto.");
    } catch (err: any) {
      console.error("Magic link error:", err);
      let msg = err.message || "";
      
      if (msg.includes("security purposes") || msg.includes("only request this after")) {
        msg = "Muitas solicitações em pouco tempo. Por favor, aguarde cerca de 1 minuto antes de pedir um novo link.";
      } else if (err.status === 403 || msg.includes('403')) {
        msg = "O Link Mágico pode estar desativado ou o limite diário foi atingido no Supabase.";
      } else if (msg.includes("User not found")) {
        msg = "E-mail não encontrado. Verifique se digitou corretamente ou crie uma conta.";
      } else {
        msg = "Erro ao enviar link: " + msg;
      }
      
      setError(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!resendEmail) return;
    setIsLoggingIn(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: resendEmail,
      });
      if (error) throw error;
      setSuccessMessage("E-mail de confirmação reenviado com sucesso! Verifique seu e-mail e pasta de SPAM.");
      setShowResend(false);
    } catch (err: any) {
      setError("Erro ao reenviar: " + err.message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleCreateGroup = async (name: string, missionId: string, regional: string, type: 'grupo' | 'celula' | 'ministério', leaderId?: string, leaderRole?: string) => {
    if (!userProfile) return;
    if (userProfile.role !== 'admin') {
      if (userProfile.role === 'regional_coordinator') {
        const targetMission = missions.find(m => m.id === missionId);
        if (targetMission && targetMission.regional !== userProfile.regional) {
          setError("Você só pode criar grupos em missões da sua regional.");
          return;
        }
      } else if (userProfile.missionId && missionId && userProfile.missionId !== missionId) {
        setError("Você só pode criar grupos na sua própria missão.");
        return;
      }
    }

    try {
      const joinCode = Math.floor(100000 + Math.random() * 900000).toString();
      let defaultLeaderRole = '';
      if (type === 'grupo') defaultLeaderRole = 'Pastor';
      else if (type === 'celula') defaultLeaderRole = 'Formador Comunitário';
      else defaultLeaderRole = 'Coordenador de Ministério';

      const payload = {
        name,
        type,
        join_code: joinCode,
        leader_id: leaderId || userProfile.uid,
        leader_role: leaderRole || defaultLeaderRole,
        mission_id: missionId,
        regional
      };

      const { data: newGroup, error } = await supabase.from('groups').insert([payload]).select().single();
      if (error) throw error;
      if (!newGroup) throw new Error("Erro ao obter dados do novo grupo.");
      
      const targetUserId = leaderId || userProfile.uid;
      let newRole = userProfile.role;
      if (userProfile.role !== 'admin' && userProfile.role !== 'coordinator') {
        if (type === 'grupo') newRole = 'pastor';
        else if (type === 'celula') newRole = 'formador';
      }
      
      const updateUserData: any = { 
        group_id: newGroup.id, 
        role: newRole,
        mission_id: missionId
      };
      
      await supabase.from('profiles').update(updateUserData).eq('id', targetUserId);
    } catch (err: any) {
      console.error("Group creation error:", err);
      setError("Erro ao criar grupo.");
    }
  };

  const handleJoinGroup = async (code: string, formativeLevel?: FormativeLevel) => {
    if (!userProfile) return;
    setIsLoggingIn(true);
    setError(null);
    try {
      // Resgate atômico no banco (valida código, limite de usos, trava de missão e papel)
      const { data, error: rpcError } = await supabase.rpc('wop_resgatar_codigo', {
        p_code: code.trim(),
        p_formative_level: formativeLevel || null
      });
      if (rpcError) {
        setError(rpcError.message || "Erro ao entrar no grupo.");
        return;
      }

      if (data?.needs_level) {
        setPendingJoin({ group: data.group as Group, codeData: { code: code.trim().toUpperCase() } as any });
        return;
      }

      setUserProfile(prev => prev ? {
        ...prev,
        role: data.role,
        missionId: data.mission_id || undefined,
        groupId: data.group_id || undefined,
        regional: data.regional || prev.regional,
        affiliations: data.affiliations || [],
        ...(formativeLevel ? { formativeLevel } : {})
      } : null);

      if (data.group) {
        setGroup({ ...data.group, missionId: data.group.mission_id, leaderId: data.group.leader_id, createdAt: data.group.created_at });
      }
      setActiveTab(data.role === 'member' ? 'calendar' : 'dashboard');
      setPendingJoin(null);
      setJoinCodeInput('');
      setIsModalOpen(null);
    } catch (err: any) {
      console.error("Join group error:", err);
      setError("Erro ao entrar no grupo.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSwitchAffiliation = async (affiliation: UserAffiliation) => {
    if (!userProfile) return;
    if (userProfile.role === 'member') {
      setError("Membros não podem trocar de afiliação manualmente. Use um código de acesso.");
      return;
    }

    try {
      const { data, error: rpcError } = await supabase.rpc('wop_switch_affiliation', {
        p_role: affiliation.role,
        p_group: affiliation.groupId || null,
        p_mission: affiliation.missionId || null
      });
      if (rpcError) {
        setError(rpcError.message || "Erro ao trocar afiliação.");
        return;
      }
      setActiveTab((data?.role || affiliation.role) === 'member' ? 'calendar' : 'dashboard');
    } catch (err: any) {
      console.error("Switch affiliation error:", err);
      setError("Erro ao trocar afiliação.");
    }
  };

  const handleLeaveGroup = async () => {
    if (!userProfile) return;
    if (!window.confirm("Tem certeza que deseja sair deste grupo? Você precisará de um novo código para entrar novamente.")) return;
    
    try {
      const { error: rpcError } = await supabase.rpc('wop_leave_group');
      if (rpcError) {
        setError(rpcError.message || "Erro ao sair do grupo.");
        return;
      }

      setGroup(null);
      setActiveTab(userProfile.role === 'member' ? 'profile' : 'dashboard');
    } catch (err: any) {
      console.error("Leave group error:", err);
      setError("Erro ao sair do grupo.");
    }
  };

  // Botão em "Meu Perfil": traz de novo o nome e a foto da conta Google (o usuário continua podendo trocar depois).
  const handleUseGoogleData = async () => {
    if (!user || !userProfile) return;
    const g = getGoogleData(user);
    if (!g.name && !g.photo) {
      setError("Sua conta Google não trouxe nome nem foto.");
      return;
    }
    try {
      const patch: any = {};
      if (g.name) patch.display_name = g.name;
      if (g.photo) patch.photo_url = g.photo;
      const { error: pErr } = await supabase.from('profiles').update(patch).eq('id', userProfile.uid);
      if (pErr) throw pErr;
      const memberPatch: any = {};
      if (g.photo) memberPatch.photo_url = g.photo;
      if (g.name) { memberPatch.name = g.name; memberPatch.display_name = g.name; }
      await supabase.from('members').update(memberPatch).eq('id', userProfile.uid);
      setUserProfile(prev => prev ? { ...prev, ...(g.name ? { displayName: g.name } : {}), ...(g.photo ? { photoURL: g.photo } : {}) } : null);
      if (g.name) setProfileFormData(prev => ({ ...prev, displayName: g.name }));
      setSuccessMessage("Nome e foto atualizados com os dados do Google.");
      refreshData();
    } catch (err: any) {
      console.error("Google profile sync error:", err);
      setError("Erro ao usar os dados do Google.");
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0] || !userProfile) return;
    const file = e.target.files[0];
    
    if (file.size > 512000) {
      setError("A imagem deve ter menos de 500KB.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const base64String = reader.result as string;
        await supabase.from('profiles').update({ photo_url: base64String }).eq('id', userProfile.uid);
        // Sync with members table
        await supabase.from('members').update({ photo_url: base64String }).eq('id', userProfile.uid);
        setUserProfile(prev => prev ? { ...prev, photoURL: base64String } : null);
        setSuccessMessage("Foto de perfil atualizada!");
        refreshData();
      } catch (err: any) {
        console.error("Photo upload error:", err);
        setError("Erro ao enviar foto.");
      }
    };
    reader.readAsDataURL(file);
  };

  const handleChangePassword = async () => {
    if (!newPassword || newPassword.length < 6) {
      setError("A senha deve ter pelo menos 6 caracteres.");
      return;
    }
    setIsChangingPassword(true);
    setError(null);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setSuccessMessage("Senha alterada com sucesso!");
      setNewPassword('');
    } catch (err: any) {
      console.error("Password change error:", err);
      setError("Erro ao alterar senha: " + formatSupabaseError(err));
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
      localStorage.clear();
      sessionStorage.clear();
      window.location.reload();
    } catch (err) {
      console.error("Logout error:", err);
      // Fallback
      localStorage.clear();
      window.location.reload();
    }
  };

  const handleDelete = async (collectionName: string, id: string) => {
    try {
      const { error } = await supabase.from(collectionName).delete().eq('id', id);
      if (error) throw error;
      refreshData();
    } catch (err: any) {
      console.error("Delete error:", err);
      setError("Erro ao excluir item.");
    }
  };

  const handleDeleteUser = async (user: UserProfile) => {
    console.log("handleDeleteUser invocado para:", user.uid);
    
    if (!user || !user.uid) {
      setError("Dados incompletos.");
      return;
    }
    
    if (!userProfile || !['admin', 'regional_coordinator', 'coordinator'].includes(userProfile.role)) {
      setError("Sem permissão para excluir usuários.");
      return;
    }

    if (user.uid === userProfile.uid) {
      setError("Não é possível excluir sua própria conta nesta aba.");
      return;
    }

    setIsLoggingIn(true);
    setError(null);

    try {
      console.log("Iniciando exclusão do usuário:", user.uid);
      
      // 1. Desvincular de Missões (Coordenador)
      await supabase.from('missions').update({ coordinator_id: null }).eq('coordinator_id', user.uid);

      // 2. Desvincular de Grupos (Líder)
      const { error: errGroups } = await supabase.from('groups').update({ leader_id: null }).eq('leader_id', user.uid);
      if (errGroups) {
        // Se leader_id não permitir nulo, vinculamos ao administrador logado
        await supabase.from('groups').update({ leader_id: userProfile.uid }).eq('leader_id', user.uid);
      }

      // 3. Limpar presença e pregação em Reuniões
      await supabase.from('meetings').update({ preacher_id: null }).eq('preacher_id', user.uid);
      const { data: mtgs } = await supabase.from('meetings').select('*');
      if (mtgs) {
        const mtgUpdates = mtgs
          .filter(m => m.attendance && Array.isArray(m.attendance) && m.attendance.includes(user.uid))
          .map(m => supabase.from('meetings').update({ 
            attendance: m.attendance.filter((id: string) => id !== user.uid) 
          }).eq('id', m.id));
        await Promise.all(mtgUpdates);
      }

      // 4. Limpar códigos de acesso usados
      const { data: codes } = await supabase.from('access_codes').select('*');
      if (codes) {
        const codeUpdates = codes
          .filter(code => code.used_by && Array.isArray(code.used_by) && code.used_by.includes(user.uid))
          .map(code => supabase.from('access_codes').update({ 
            used_by: code.used_by.filter((id: string) => id !== user.uid) 
          }).eq('id', code.id));
        await Promise.all(codeUpdates);
      }

      // 5. Deletar registros de Comunhão e Membros
      await supabase.from('communions').delete().eq('member_id', user.uid);
      await supabase.from('members').delete().eq('id', user.uid);

      // 6. Deletar Profile (Passo final)
      const { error: pError } = await supabase.from('profiles').delete().eq('id', user.uid);
      if (pError) throw pError;

      setSuccessMessage("Usuário removido com sucesso.");
      setAllUsers(prev => prev.filter(u => u.uid !== user.uid));
      setMembers(prev => prev.filter(m => m.id !== user.uid));
      setIsModalOpen(null);
      setEditingItem(null);
      refreshData();
    } catch (err: any) {
      console.error("Erro crítico na exclusão:", err);
      setError("Falha ao excluir usuário: " + (err.message || "Erro de banco de dados."));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const syncAllUsersToMembers = async () => {
    if (!userProfile || userProfile.role !== 'admin') return;
    setIsLoggingIn(true);
    try {
      const { data: profiles, error: pError } = await supabase.from('profiles').select('*');
      if (pError) throw pError;
      if (!profiles) return;

      const { data: existingMembers, error: mFetchError } = await supabase.from('members').select('id, type');
      if (mFetchError) throw mFetchError;

      const memberMap = new Map(existingMembers?.map(m => [m.id, mapMemberTypeFromDb(m.type)]));

      const memberUpserts = profiles.map(p => {
        // Preservar CV/CAL se o perfil estiver como 'obra'
        let currentType = mapMemberTypeFromDb(p.member_type);
        const savedMemberType = memberMap.get(p.id);
        
        if (currentType === 'obra' && (savedMemberType === 'CV' || savedMemberType === 'CAL')) {
          currentType = savedMemberType;
        }

        return {
          id: p.id,
          name: p.display_name || p.email?.split('@')[0] || 'Usuário Sem Nome',
          photo_url: p.photo_url || null,
          birth_date: formatDateToDb(p.birth_date),
          phone: p.phone || null,
          mission_id: p.mission_id || null,
          group_id: p.group_id || null,
          regional: p.regional || null,
          type: mapMemberTypeToDb(currentType),
          status: mapStatusToDb(p.status),
          instagram: p.instagram || null,
          formative_level: p.formative_level || null
        };
      });

      // Executa o upsert com os campos garantidos
      const { error: mError } = await supabase.from('members').upsert(memberUpserts, { onConflict: 'id' });
      if (mError) {
        console.error("Erro detalhado no upsert de membros:", mError);
        throw new Error("Dados inválidos ou erro de permissão na tabela membros.");
      }

      setSuccessMessage(`${profiles.length} usuários sincronizados. Status CV/CAL preservados.`);
      refreshData();
    } catch (err: any) {
      console.error("Sync all error:", err);
      setError("Erro ao sincronizar usuários: " + formatSupabaseError(err));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleToggleAttendance = async (meetingId: string, memberId: string) => {
    const meeting = meetings.find(m => m.id === meetingId);
    if (!meeting) return;

    const attendance = Array.isArray(meeting.attendance) ? meeting.attendance : [];
    const newAttendance = attendance.includes(memberId)
      ? attendance.filter(id => id !== memberId)
      : [...attendance, memberId];

    try {
      const { error } = await supabase.from('meetings').update({ attendance: newAttendance }).eq('id', meetingId);
      if (error) throw error;

      // Update member status logic remains the same but with update to members table
      const member = members.find(m => m.id === memberId);
      if (member && member.status !== 'desligado') {
        const groupMeetings = meetings
          .filter(m => m.groupId === member.groupId)
          .sort((a, b) => safeToDate(b.date)!.getTime() - safeToDate(a.date)!.getTime());
        const updatedMeetings = groupMeetings.map(m => m.id === meetingId ? { ...m, attendance: newAttendance } : m);
        const last4 = updatedMeetings.slice(0, 4);
        const presences = last4.filter(m => (Array.isArray(m.attendance) ? m.attendance : []).includes(memberId)).length;
        const total = last4.length;

        let newStatus: MemberStatus = 'evadido';
        if (total > 0) {
          const frequency = presences / total;
          if (frequency >= 0.75) newStatus = 'frequente';
          else if (frequency >= 0.25) newStatus = 'flutuante';
          else newStatus = 'evadido';
        }

        if (newStatus !== member.status) {
          await supabase.from('members').update({ status: newStatus }).eq('id', memberId);
        }
      }
      refreshData();
    } catch (err: any) {
      console.error("Attendance update error:", err);
    }
  };

  const handleExportExcel = () => {
    const data = [
      {
        name: 'Membros',
        content: members.map(m => ({
          Nome: m.name,
          Missão: missions.find(miss => miss.id === m.missionId)?.name || 'N/A',
          Grupo: allGroups.find(g => g.id === m.groupId)?.name || 'N/A',
          Ministério: allGroups.find(g => g.id === m.ministryId)?.name || 'N/A',
          Status: m.status,
          Tipo: m.type,
          'Nível Formativo': m.formativeLevel || 'N/A',
          Função: m.role || 'N/A',
          Telefone: m.phone || 'N/A',
          'Data de Nascimento': (() => {
            const d = safeToDate(m.birthDate);
            return d ? format(d, 'dd/MM/yyyy') : 'N/A';
          })(),
          'Membro Desde': m.joinedAt ? format(safeToDate(m.joinedAt)!, 'dd/MM/yyyy') : 'N/A'
        }))
      },
      {
        name: 'Encontros',
        content: meetings.map(m => ({
          Tema: m.theme,
          Data: format(safeToDate(m.date)!, 'dd/MM/yyyy HH:mm'),
          Pregador: m.preacher || 'N/A',
          Missão: missions.find(miss => miss.id === m.missionId)?.name || 'N/A',
          Grupo: allGroups.find(g => g.id === m.groupId)?.name || 'N/A',
          Presentes: m.attendance.length,
          Descrição: m.description?.replace(/<[^>]*>?/gm, '') || 'N/A'
        }))
      },
      {
        name: 'Comunhão',
        content: communions.map(c => ({
          Membro: members.find(m => m.id === c.memberId)?.name || 'N/A',
          'Mês Referência': c.month || format(safeToDate(c.date)!, 'MM/yyyy'),
          Data: format(safeToDate(c.date)!, 'dd/MM/yyyy'),
          Tipo: 'Comunhão de Bens',
          Missão: missions.find(miss => miss.id === c.missionId)?.name || 'N/A',
          Grupo: allGroups.find(g => g.id === c.groupId)?.name || 'N/A',
          Descrição: c.description || 'N/A'
        }))
      },
      {
        name: 'Grupos',
        content: allGroups.map(g => ({
          Nome: g.name,
          Tipo: g.type || 'grupo',
          Missão: missions.find(miss => miss.id === g.missionId)?.name || 'N/A',
          'Código de Acesso': g.joinCode,
          'Data de Criação': g.createdAt ? format(safeToDate(g.createdAt)!, 'dd/MM/yyyy') : 'N/A'
        }))
      }
    ];

    const wb = XLSX.utils.book_new();
    data.forEach((sheet) => {
      const ws = XLSX.utils.json_to_sheet(sheet.content);
      XLSX.utils.book_append_sheet(wb, ws, sheet.name);
    });
    XLSX.writeFile(wb, `WOP_Export_${format(new Date(), 'dd-MM-yyyy')}.xlsx`);
  };

    // XLSX export function

  if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6 text-center">
        <div className="max-w-md bg-white p-8 rounded-2xl shadow-xl border border-red-100">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto mb-6">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Configuração Ausente</h2>
          <p className="text-gray-600 mb-6">
            As credenciais do Supabase não foram encontradas. Vá em <b>Settings</b> e adicione as chaves <b>VITE_SUPABASE_URL</b> e <b>VITE_SUPABASE_ANON_KEY</b>.
          </p>
          <button 
            onClick={() => window.location.reload()}
            className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl transition-colors"
          >
            Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-gray-500 font-medium animate-pulse">
              Iniciando WOP Sh...
            </p>
            <div className="mt-20 flex flex-col items-center gap-4">
              <div className="flex flex-col gap-2 w-64">
                <button 
                  onClick={() => setIsAuthReady(true)}
                  className="w-full text-sm bg-indigo-600 text-white px-4 py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg"
                >
                  Iniciar agora (Pular espera)
                </button>
                <button 
                  onClick={() => {
                    localStorage.clear();
                    window.location.reload();
                  }}
                  className="w-full text-xs text-red-500 hover:bg-red-50 px-4 py-2 rounded-xl transition-all font-medium"
                >
                  Limpar caches e reiniciar
                </button>
              </div>
              <div className="text-[10px] text-gray-400 font-mono mt-4 text-center border-t border-gray-100 pt-4 w-64">
                Status: Autenticando...<br/>
                Modo: {window.self !== window.top ? 'Frame' : 'Direto'}
              </div>
            </div>
          </div>
        </div>
    );
  }

  if (user && !userProfile) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-6 max-w-sm w-full">
          <div className="w-20 h-20 bg-white rounded-3xl shadow-xl flex items-center justify-center relative">
            <div className="absolute inset-0 border-4 border-indigo-600 border-t-transparent rounded-3xl animate-spin"></div>
            <LucideUser className="w-10 h-10 text-indigo-600" />
          </div>
          <div className="text-center">
            <h2 className="text-xl font-black text-gray-900 tracking-tighter mb-2">Preparando Acesso</h2>
            <p className="text-gray-500 font-medium animate-pulse">
              {isAuthReady ? 'Sincronizando seu perfil...' : 'Carregando perfil de acesso...'}
            </p>
          </div>
          
          <button 
            onClick={handleLogout}
            className="mt-8 text-xs text-gray-400 hover:text-red-500 font-bold transition-colors py-2 uppercase tracking-widest"
          >
            Sair e tentar outro e-mail
          </button>

          <div className="text-[10px] text-gray-300 font-mono text-center border-t border-gray-100 pt-4 w-full mt-4">
            Aguarde um instante enquanto configuramos tudo.<br/>
            UID: {user.id.substring(0,12)}
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen relative">
        <AnimatePresence>
          {successMessage && (
            <div className="fixed top-4 left-4 right-4 z-[100] pointer-events-none">
              <motion.div 
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="bg-green-50 border border-green-200 text-green-700 px-6 py-4 rounded-2xl shadow-xl flex items-center gap-3 max-w-md mx-auto pointer-events-auto"
              >
                <CheckCircle className="w-6 h-6 flex-shrink-0" />
                <p className="text-sm font-bold">{successMessage}</p>
                <button onClick={() => setSuccessMessage(null)} className="ml-auto">
                  <X className="w-5 h-5" />
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
        
        <Modal
          open={showResend}
          onClose={() => setShowResend(false)}
          title="E-mail não confirmado"
          footer={
            <ModalActions
              onCancel={() => setShowResend(false)}
              onConfirm={handleResendConfirmation}
              confirmLabel={isLoggingIn ? 'Enviando...' : 'Reenviar link'}
              disabled={isLoggingIn}
            />
          }
        >
          <div className="text-center">
            <div className="w-20 h-20 bg-indigo-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <Clock className="w-10 h-10 text-indigo-600" />
            </div>
            <p className="text-gray-500 mb-6 font-medium">
              Ainda não recebemos a confirmação para <strong>{resendEmail}</strong>.
              Isso pode demorar alguns minutos ou cair no SPAM.
            </p>
            <button
              type="button"
              onClick={() => handleMagicLink(resendEmail)}
              disabled={isLoggingIn}
              className="sh-btn sh-btn-secondary sh-btn-block"
            >
              Entrar com Link Mágico
            </button>
          </div>
        </Modal>

        {authMode === 'login' ? (
          <LoginView 
            onEmailLogin={handleEmailLogin} 
            onSwitchToRegister={() => setAuthMode('register')} 
            isLoggingIn={isLoggingIn}
            onMagicLink={handleMagicLink}
            onGoogleLogin={handleLogin}
          />
        ) : (
          <RegisterView 
            onEmailLogin={handleEmailLogin} 
            onSwitchToLogin={() => setAuthMode('login')} 
            isLoggingIn={isLoggingIn}
          />
        )}
      </div>
    );
  }

  if (isProfileIncomplete(userProfile)) {
    return (
      <CompleteProfileView 
        userProfile={userProfile!}
        onSave={handleUpdateProfile}
        isSaving={isLoggingIn}
        missions={missionsView}
        onLogout={handleLogout}
      />
    );
  }

  // Se for admin especial, pode pular seleção de grupo ou ir direto para o dashboard
  const isSpecialAdmin = checkIsAdminEmail(userProfile?.email);

  if (!userProfile?.groupId && !isSpecialAdmin && userProfile?.role !== 'admin' && userProfile?.role !== 'coordinator' && userProfile?.role !== 'formador' && userProfile?.role !== 'regional_coordinator') {
    return (
      <GroupSelectionView 
        missions={missionsView}
        onCreate={handleCreateGroup} 
        onJoin={handleJoinGroup} 
        role={userProfile.role} 
        userProfile={userProfile}
        isLoggingIn={isLoggingIn}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <AnimatePresence>
        {successMessage && (
          <div className="fixed top-4 left-4 right-4 z-[100] pointer-events-none">
            <motion.div 
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="bg-green-50 border border-green-200 text-green-700 px-6 py-4 rounded-2xl shadow-xl flex items-center gap-3 max-w-md mx-auto pointer-events-auto"
            >
              <CheckCircle className="w-6 h-6 flex-shrink-0" />
              <p className="text-sm font-bold">{successMessage}</p>
              <button onClick={() => setSuccessMessage(null)} className="ml-auto">
                <X className="w-5 h-5" />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {error && <ErrorOverlay error={error} reset={() => setError(null)} />}
      
      {userProfile && (
        <>
          <Navbar 
            user={userProfile} 
            onLogout={handleLogout} 
            onProfileClick={() => setActiveTab('profile')}
            onMenuClick={() => setIsSidebarOpen(o => !o)}
            menuOpen={isSidebarOpen}
          />
          <div className="flex">
            <Sidebar 
              activeTab={activeTab} 
              setActiveTab={setActiveTab} 
              role={userProfile.role} 
              isOpen={isSidebarOpen}
              onClose={() => setIsSidebarOpen(false)}
            />
            <main className="flex-1 p-6 md:p-10 overflow-auto h-[calc(100vh-73px)]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.2 }}
                >
                  {activeTab === 'dashboard' && (
                    <Dashboard 
                      members={members} 
                      meetings={meetings} 
                      communions={communions} 
                      isAdmin={userProfile.role === 'admin' || userProfile.role === 'regional_coordinator'}
                      group={group}
                      allGroups={allGroups}
                      missions={missionsView}
                      role={userProfile.role}
                      userProfile={userProfile}
                      handleExportExcel={handleExportExcel}
                    />
                  )}
                  {activeTab === 'calendar' && (
                    <CalendarView 
                      meetings={meetings} 
                      groups={allGroups}
                      missions={missionsView.filter(m => userProfile.role === 'admin' || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional))}
                      onAdd={(defaultData) => { 
                        setEditingItem(defaultData || null); 
                        setActiveTab('meeting-form');
                      }} 
                      onEdit={(m) => { 
                        setEditingItem(m); 
                        setActiveTab('meeting-form');
                      }}
                      onDelete={(id) => handleDelete('meetings', id)}
                      onToggleAttendance={handleToggleAttendance}
                      members={members}
                      canEdit={['admin', 'pastor', 'formador', 'coordinator', 'ministry_coordinator', 'nucleo', 'regional_coordinator'].includes(userProfile.role)}
                      isAdmin={userProfile.role === 'admin' || userProfile.role === 'regional_coordinator'}
                      userProfile={userProfile}
                    />
                  )}
                  {activeTab === 'meeting-form' && (
                    <MeetingFormView 
                      onClose={() => setActiveTab('calendar')}
                      users={allUsers}
                      missions={missionsView}
                      userProfile={userProfile!}
                      groups={allGroups}
                      isAdmin={['admin', 'regional_coordinator'].includes(userProfile?.role || '')}
                      initialData={editingItem || undefined}
                      onSave={async (data) => {
                        try {
                          if (!data) throw new Error("Dados da reunião ausentes.");
                          
                          const sanitized = sanitizeData(data);
                          const meetingDate = (data.date && safeToDate(data.date)?.toISOString()) || new Date().toISOString();
                          
                          if (editingItem && editingItem.id) {
                            const attendance = Array.isArray(editingItem.attendance) ? editingItem.attendance : [];
                            const targetGroupId = data.type === 'assembleia' ? null : (data.groupId || editingItem.groupId || null);
                            const targetGroup = allGroups.find(g => g.id === targetGroupId);
                            // If type is assembleia and no missionId was provided by user, but it was previously set, keep it. 
                            const targetMissionId = data.missionId || targetGroup?.missionId || editingItem.missionId || userProfile?.missionId || '';
                            const targetMission = missions.find(m => m.id === targetMissionId);
                            
                    const payload: any = {
                      theme: sanitized.theme,
                      type: sanitized.type,
                      date: meetingDate,
                      attendance,
                      mission_id: targetMissionId || null,
                      group_id: targetGroupId || null,
                      ministry_id: data.ministryId || null,
                      preacher_id: data.preacherId || null,
                      regional: targetMission?.regional || userProfile?.regional || '',
                      video_urls: data.videoUrls || []
                    };
                    const { error } = await supabase.from('meetings').update(payload).eq('id', editingItem.id);
                            if (error) throw error;
                            setSuccessMessage("Reunião atualizada com sucesso!");
                          } else {
                            const targetGroupId = data.type === 'assembleia' ? null : (data.groupId || null);
                            const targetGroup = allGroups.find(g => g.id === targetGroupId);
                            const targetMissionId = data.missionId || targetGroup?.missionId || userProfile?.missionId || '';
                            const targetMission = missions.find(m => m.id === targetMissionId);
                            
                    const payload = {
                      ...sanitized,
                      date: meetingDate,
                      attendance: [],
                      group_id: targetGroupId || null,
                      mission_id: targetMissionId || null,
                      ministry_id: data.ministryId || null,
                      preacher_id: data.preacherId || null,
                      regional: targetMission?.regional || userProfile?.regional || '',
                      video_urls: data.videoUrls || []
                    };
                    delete payload.missionId; delete payload.groupId; delete payload.preacherId;
                    delete payload.ministryId; delete payload.videoUrls;

                            const { error } = await supabase.from('meetings').insert([payload]);
                            if (error) throw error;
                            setSuccessMessage("Reunião agendada com sucesso!");
                          }
                          refreshData();
                          setActiveTab('calendar');
                          setEditingItem(null);
                        } catch (err: any) {
                          console.error("Erro ao salvar reunião:", err);
                          setError("Falha ao salvar reunião.");
                        }
                      }}
                    />
                  )}
                  {activeTab === 'members' && (
                    <MembersView 
                      members={members} 
                      groups={allGroups}
                      missions={missionsView.filter(m => userProfile.role === 'admin' || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional))}
                      meetings={meetings}
                      onAdd={() => { setEditingItem(null); setIsModalOpen('member'); }} 
                      onEdit={(m) => { setEditingItem(m); setIsModalOpen('member'); }}
                      onDelete={(id) => handleDelete('members', id)}
                      canEdit={['admin', 'pastor', 'formador', 'coordinator', 'regional_coordinator', 'ministry_coordinator', 'nucleo'].includes(userProfile.role)}
                      isAdmin={userProfile.role === 'admin' || userProfile.role === 'regional_coordinator'}
                      handleExportExcel={handleExportExcel}
                      userProfile={userProfile}
                    />
                  )}
                  {activeTab === 'communion' && (
                    <CommunionView 
                      communions={communions} 
                      members={members}
                      missions={missionsView.filter(m => userProfile.role === 'admin' || userProfile.role === 'coordinator' || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional))}
                      groups={allGroups}
                      isAdmin={userProfile.role === 'admin' || userProfile.role === 'regional_coordinator'}
                      userProfile={userProfile}
                      onAdd={(missionId, groupId) => { 
                        setCommunionMissionFilter(missionId);
                        setCommunionGroupFilter(groupId || null);
                        setEditingItem(null); 
                        setIsModalOpen('communion'); 
                      }} 
                      onEdit={(c) => { 
                        setEditingItem(c); 
                        setCommunionGroupFilter(null);
                        setIsModalOpen('communion'); 
                      }}
                      onDelete={(id) => handleDelete('communions', id)}
                      canEdit={['admin', 'pastor', 'formador', 'coordinator', 'regional_coordinator', 'ministry_coordinator', 'nucleo'].includes(userProfile.role)}
                    />
                  )}
                  {activeTab === 'groups' && (
                    selectedGroupForDashboard ? (
                      <GroupDashboardView 
                        group={selectedGroupForDashboard}
                        members={members}
                        meetings={meetings}
                        communions={communions}
                        users={allUsers}
                        onClose={() => setSelectedGroupForDashboard(null)}
                        onAddMember={(groupId) => {
                          setEditingItem(null); 
                          setIsModalOpen('member');
                        }}
                      />
                    ) : (
                      <GroupsView 
                        groups={allGroups} 
                        missions={missionsView} 
                        onAdd={() => { setEditingItem(null); setIsModalOpen('group'); }}
                        onEdit={(g) => { setEditingItem(g); setIsModalOpen('group'); }}
                        onDelete={(id) => handleDelete('groups', id)}
                        onSelectGroup={(g) => setSelectedGroupForDashboard(g)}
                        isAdmin={userProfile.role === 'admin' || userProfile.role === 'regional_coordinator'}
                        userProfile={userProfile}
                        initialMissionFilter={groupsMissionFilter}
                        onMissionFilterChange={setGroupsMissionFilter}
                      />
                    )
                  )}
                  {activeTab === 'missions' && (['admin', 'coordinator', 'regional_coordinator'].includes(userProfile.role)) && (
                    isModalOpen === 'mission' ? (
                      <MissionFormPage 
                        users={allUsers}
                        missions={missions}
                        initialData={editingItem}
                        isAdmin={userProfile.role === 'admin'}
                        onClose={() => { setIsModalOpen(null); setEditingItem(null); }} 
                        onSave={async (data) => {
                          try {
                            const sanitized = sanitizeData(data);
                            let missionId = editingItem?.id || '';
                            const oldCoordinatorId = editingItem?.coordinator_id || editingItem?.coordinatorId;
                            const newCoordinatorId = data.coordinatorId;

                            const payload: any = {
                              name: sanitized.name,
                              regional: sanitized.regional || null,
                              coordinator_id: newCoordinatorId || null
                            };

                            if (editingItem && editingItem.id) {
                              const { error } = await supabase.from('missions').update(payload).eq('id', editingItem.id);
                              if (error) throw error;
                            } else {
                              const { data: newMission, error } = await supabase.from('missions').insert([payload]).select();
                              if (error) throw error;
                              if (!newMission || newMission.length === 0) {
                                // Sometimes RLS prevents returning the inserted row even if success
                                // We'll try to find it by name and regional if it's missing
                                const { data: verif } = await supabase.from('missions').select('id').eq('name', payload.name).eq('regional', payload.regional).order('created_at', { ascending: false }).limit(1);
                                if (verif && verif.length > 0) {
                                  missionId = verif[0].id;
                                } else {
                                  throw new Error("Falha ao recuperar ID da nova missão.");
                                }
                              } else {
                                missionId = newMission[0].id;
                              }
                            }

                            // Handle coordinator change
                            if (newCoordinatorId) {
                              // For the NEW coordinator, we update their profile
                              const { data: profile } = await supabase.from('profiles').select('*').eq('id', newCoordinatorId).single();
                              if (profile) {
                                const affiliations = profile.affiliations || [];
                                const otherAffiliations = affiliations.filter((a: any) => a.missionId !== missionId);
                                const newAffiliation = { role: 'coordinator', missionId, missionName: data.name };
                                const updatedAffiliations = [...otherAffiliations, newAffiliation];
                                
                                await supabase.from('profiles').update({ 
                                  role: profile.role === 'admin' || profile.role === 'regional_coordinator' ? profile.role : 'coordinator',
                                  mission_id: missionId,
                                  affiliations: updatedAffiliations 
                                }).eq('id', newCoordinatorId);
                              }
                            }

                            // If the coordinator changed, the OLD one needs to be updated too
                            if (oldCoordinatorId && oldCoordinatorId !== newCoordinatorId) {
                               const { data: oldProfile } = await supabase.from('profiles').select('*').eq('id', oldCoordinatorId).single();
                               if (oldProfile) {
                                 const updatedAffiliations = (oldProfile.affiliations || []).filter((a: any) => a.missionId !== missionId);
                                 const updateData: any = { affiliations: updatedAffiliations };
                                 
                                 if (oldProfile.mission_id === missionId) {
                                   if (updatedAffiliations.length > 0) {
                                     updateData.mission_id = updatedAffiliations[0].missionId;
                                     updateData.role = updatedAffiliations[0].role;
                                   } else {
                                     updateData.mission_id = null;
                                     updateData.role = oldProfile.role === 'admin' || oldProfile.role === 'regional_coordinator' ? oldProfile.role : 'member';
                                   }
                                 }
                                 await supabase.from('profiles').update(updateData).eq('id', oldCoordinatorId);
                               }
                            }

                            setIsModalOpen(null);
                            setEditingItem(null);
                            setSuccessMessage("Missão salva com sucesso!");
                            refreshData();
                          } catch (err: any) {
                            console.error("Mission save error:", err);
                            setError("Erro ao salvar missão: " + formatSupabaseError(err));
                          }
                        }}
                      />
                    ) : (
                      <MissionsView 
                        missions={missionsView.filter(m => 
                          userProfile.role === 'admin' || 
                          (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional) ||
                          m.id === userProfile.missionId
                        )}
                        users={allUsers}
                        members={members}
                        communions={communions}
                        onAdd={() => { setEditingItem(null); setIsModalOpen('mission'); }}
                        onEdit={(m) => { setEditingItem(m); setIsModalOpen('mission'); }}
                        onDelete={(id) => handleDelete('missions', id)}
                        isAdmin={userProfile.role === 'admin'}
                        isRegional={userProfile.role === 'regional_coordinator'}
                        onMissionClick={(missionId) => {
                          setGroupsMissionFilter(missionId);
                          setActiveTab('groups');
                        }}
                      />
                    )
                  )}
                  {activeTab === 'users' && ['admin', 'coordinator', 'regional_coordinator'].includes(userProfile.role) && (
                    isModalOpen === 'user' && editingItem ? (
                      <EditUserView 
                        user={editingItem}
                        groups={allGroups}
                        missions={missions}
                        meetings={meetings}
                        onClose={() => { setIsModalOpen(null); setEditingItem(null); }} 
                        currentUserRole={userProfile?.role || 'member'}
                        onDelete={() => handleDeleteUser(editingItem)}
                        onSave={async (data) => {
                          try {
                            const sanitized = sanitizeData(data);
                            
                            // Update affiliations if role or mission/group changed
                            if (data.role || data.missionId || data.groupId || data.regional) {
                              const newRole = (data.role || editingItem.role) as UserRole;
                              const newMissionId = data.missionId !== undefined ? data.missionId : editingItem.missionId;
                              const newGroupId = data.groupId !== undefined ? data.groupId : editingItem.groupId;
                              const newRegional = data.regional !== undefined ? data.regional : editingItem.regional;
                              
                              const newAffiliation: UserAffiliation = {
                                role: newRole,
                                ...(newMissionId && { missionId: newMissionId }),
                                ...(newGroupId && { groupId: newGroupId }),
                                ...(newMissionId && { missionName: missions.find(m => m.id === newMissionId)?.name }),
                                ...(newGroupId && { groupName: allGroups.find(g => g.id === newGroupId)?.name })
                              };
                              
                              const currentAffiliations = editingItem.affiliations || [];
                              const updatedAffiliations = [
                                ...currentAffiliations.filter(a => 
                                  (newMissionId && a.missionId !== newMissionId) || 
                                  (newGroupId && a.groupId !== newGroupId)
                                ),
                                newAffiliation
                              ];
                              sanitized.affiliations = updatedAffiliations;
                              sanitized.regional = newRegional || null;

                              // If promoted to coordinator, update the mission document
                              if (newRole === 'coordinator' && newMissionId) {
                                const { error: missionError } = await supabase.from('missions').update({ 
                                  coordinator_id: editingItem.uid 
                                }).eq('id', newMissionId);
                                if (missionError) throw missionError;
                              }
                            }

                            const birth_date_sanitized = formatDateToDb(data.birthDate || editingItem.birthDate);
                            const memberTypeForUpdate = data.memberType || editingItem.memberType;
                            const formativeLevelFinal = data.formativeLevel || editingItem.formativeLevel || null;
                            const dbMemberType = mapMemberTypeToDb(memberTypeForUpdate);
                            
                            // Preservar CV/CAL na tabela members
                            let finalMemberType = dbMemberType;
                            if ((editingItem.memberType === 'CV' || editingItem.memberType === 'CAL') && dbMemberType === 'obra') {
                              finalMemberType = mapMemberTypeToDb(editingItem.memberType);
                            }

                            const { error: profileError } = await supabase.from('profiles').update({
                              display_name: sanitized.displayName !== undefined ? sanitized.displayName : editingItem.displayName,
                              photo_url: sanitized.photoURL !== undefined ? sanitized.photoURL : editingItem.photoURL,
                              mission_id: sanitized.missionId !== undefined ? sanitized.missionId : editingItem.missionId,
                              group_id: sanitized.groupId !== undefined ? sanitized.groupId : editingItem.groupId,
                              role: sanitized.role || editingItem.role,
                              phone: sanitized.phone !== undefined ? sanitized.phone : editingItem.phone,
                              birth_date: birth_date_sanitized,
                              regional: sanitized.regional !== undefined ? sanitized.regional : editingItem.regional,
                              affiliations: sanitized.affiliations || editingItem.affiliations,
                              status: sanitized.status || editingItem.status || 'frequente',
                              member_type: dbMemberType,
                              formative_level: formativeLevelFinal
                            }).eq('id', editingItem.uid);
                            
                            if (profileError) throw profileError;

                            // Sync with members table
                            const { error: memberError } = await supabase.from('members').upsert({
                              id: editingItem.uid,
                              name: sanitized.displayName !== undefined ? sanitized.displayName : editingItem.displayName,
                              birth_date: birth_date_sanitized,
                              phone: sanitized.phone !== undefined ? sanitized.phone : editingItem.phone,
                              mission_id: sanitized.missionId !== undefined ? sanitized.missionId : (editingItem.missionId || null),
                              group_id: sanitized.groupId !== undefined ? sanitized.groupId : (editingItem.groupId || null),
                              status: mapStatusToDb(sanitized.status || editingItem.status),
                              type: mapMemberTypeToDb(finalMemberType),
                              formative_level: formativeLevelFinal,
                              regional: sanitized.regional !== undefined ? sanitized.regional : (editingItem.regional || null),
                              instagram: sanitized.instagram !== undefined ? sanitized.instagram : (editingItem.instagram || null)
                            });

                            if (memberError) console.error("Sync member error:", memberError);
                            
                            setIsModalOpen(null);
                            setEditingItem(null);
                            refreshData();
                            setSuccessMessage("Usuário atualizado com sucesso!");
                          } catch (err: any) {
                            console.error("User update error:", err);
                            setError("Erro ao atualizar usuário: " + (err.message || "Erro desconhecido"));
                          }
                        }}
                      />
                    ) : (
                      <UsersView 
                        users={allUsers.filter(u => 
                          userProfile.role === 'admin' || 
                          u.missionId === userProfile.missionId ||
                          (userProfile.role === 'regional_coordinator' && (u.regional === userProfile.regional || missions.find(m => m.id === u.missionId)?.regional === userProfile.regional))
                        )} 
                        groups={allGroups}
                        missions={missions.filter(m => userProfile.role === 'admin' || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional))}
                        onEdit={(u) => { setEditingItem(u); setIsModalOpen('user'); }}
                        onDelete={(u) => {
                          console.log("Clique no botão excluir para usuário:", u);
                          handleDeleteUser(u);
                        }}
                        onSync={syncAllUsersToMembers}
                        isAdmin={userProfile && ['admin', 'regional_coordinator', 'coordinator'].includes(userProfile.role)}
                      />
                    )
                  )}
                  {activeTab === 'profile' && (
                    <div className="max-w-2xl mx-auto space-y-8">
                      <header>
                        <h2 className="text-3xl font-bold text-gray-900 tracking-tight">Meu Perfil</h2>
                        <p className="text-gray-500">Gerencie suas informações pessoais.</p>
                      </header>
                      <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 flex flex-col items-center text-center">
                        <div className="relative group mb-6">
                          <img 
                            src={userProfile.photoURL || `https://ui-avatars.com/api/?name=${userProfile.displayName}`} 
                            alt="Avatar" referrerPolicy="no-referrer" 
                            className="w-32 h-32 rounded-full border-4 border-indigo-50 shadow-lg object-cover"
                          />
                          <label className="absolute bottom-0 right-0 bg-indigo-600 text-white p-2 rounded-full cursor-pointer shadow-lg hover:bg-indigo-700 transition-all">
                            <Camera className="w-4 h-4" />
                            <input 
                              type="file" 
                              className="hidden" 
                              accept="image/*"
                              onChange={handlePhotoUpload}
                            />
                          </label>
                        </div>
                        <h3 className="text-2xl font-bold text-gray-900">{userProfile.displayName}</h3>
                        <p className="text-indigo-600 font-semibold capitalize mb-2">{getRoleLabel(userProfile.role)}</p>
                        <p className="text-gray-500 mb-4">{userProfile.email}</p>
                        {getGoogleData(user).hasGoogle && (getGoogleData(user).name || getGoogleData(user).photo) && (
                          <button
                            type="button"
                            onClick={handleUseGoogleData}
                            className="mb-8 text-xs font-bold text-indigo-600 hover:underline"
                          >
                            Usar nome e foto da minha conta Google
                          </button>
                        )}
                        
                        <div className="w-full space-y-6 text-left">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Nome Completo</label>
                                <input 
                                  type="text" 
                                  value={profileFormData.displayName || ''}
                                  onChange={(e) => setProfileFormData(prev => ({ ...prev, displayName: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                  placeholder="Seu nome"
                                />
                            </div>
                            <div className="p-4 bg-gray-50 rounded-2xl">
                              <p className="text-xs font-bold text-gray-400 uppercase mb-1">Grupo Atual</p>
                              <div className="flex items-center justify-between">
                                <p className="font-bold text-gray-900">{group?.name || 'Nenhum'}</p>
                                {userProfile.role !== 'admin' && userProfile.groupId && (
                                  <button 
                                    onClick={handleLeaveGroup}
                                    className="text-[10px] font-bold text-red-500 hover:text-red-700 uppercase tracking-wider"
                                  >
                                    Sair do Grupo
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="p-4 bg-gray-50 rounded-2xl">
                              <p className="text-xs font-bold text-gray-400 uppercase mb-1">Membro Desde</p>
                              <p className="font-bold text-gray-900">
                                {(() => {
                                  const d = safeToDate(userProfile.createdAt);
                                  return d ? format(d, 'dd/MM/yyyy') : 'N/A';
                                })()}
                              </p>
                            </div>
                          </div>

                          <div className="space-y-4 pt-4 border-t border-gray-50">
                            <h4 className="font-bold text-gray-900">Minhas Afiliações</h4>
                            <div className="grid gap-3">
                              {userProfile.affiliations?.map((aff, idx) => (
                                <div 
                                  key={idx} 
                                  className={`p-4 rounded-xl border-2 transition-all flex items-center justify-between ${
                                    (aff.groupId === userProfile.groupId && aff.missionId === userProfile.missionId)
                                      ? 'border-indigo-600 bg-indigo-50' 
                                      : 'border-gray-100 hover:border-indigo-100'
                                  }`}
                                >
                                  <div>
                                    <p className="font-bold text-gray-900 text-sm">
                                      {aff.groupName || aff.missionName || '-'}
                                    </p>
                                    <p className="text-[10px] text-gray-500 capitalize">
                                      {getRoleLabel(aff.role as UserRole)}{aff.missionName ? ` • ${aff.missionName}` : ''}
                                    </p>
                                  </div>
                                  {(['admin', 'coordinator', 'pastor', 'formador', 'ministry_coordinator', 'nucleo'].includes(userProfile.role)) && (aff.groupId !== userProfile.groupId || aff.missionId !== userProfile.missionId) && (
                                    <button 
                                      onClick={() => handleSwitchAffiliation(aff)}
                                      className="px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-[10px] font-bold text-gray-700 hover:bg-gray-50 transition-all"
                                    >
                                      Trocar
                                    </button>
                                  )}
                                </div>
                              ))}
                              {userProfile.role !== 'admin' && (
                                <button 
                                  onClick={() => setIsModalOpen('join')}
                                  className="w-full py-3 border-2 border-dashed border-gray-200 rounded-xl text-gray-400 text-xs font-bold hover:border-indigo-300 hover:text-indigo-500 transition-all flex items-center justify-center gap-2"
                                >
                                  <Plus className="w-4 h-4" /> Vincular Novo Grupo / Cargo
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="space-y-4 pt-4 border-t border-gray-50">
                            <h4 className="font-bold text-gray-900 flex items-center gap-2">
                              <Award className="w-5 h-5 text-indigo-600" />
                              Meu Histórico de Pregações
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              {meetings.filter(m => m.preacherId === userProfile.uid).length > 0 ? (
                                meetings
                                  .filter(m => m.preacherId === userProfile.uid)
                                  .sort((a, b) => (safeToDate(b.date)?.getTime() || 0) - (safeToDate(a.date)?.getTime() || 0))
                                  .map(m => (
                                    <div key={m.id} className="p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                      <p className="text-[10px] font-black text-indigo-600 uppercase tracking-tighter mb-1">
                                        {(() => {
                                          const d = safeToDate(m.date);
                                          return d ? format(d, 'dd/MM/yyyy') : 'N/A';
                                        })()} • {m.type}
                                      </p>
                                      <p className="font-bold text-gray-900 text-sm leading-tight">{m.theme}</p>
                                      <p className="text-[10px] text-gray-500 mt-1">
                                        {allGroups.find(g => g.id === m.groupId)?.name || 'Grupo desconhecido'}
                                      </p>
                                    </div>
                                  ))
                              ) : (
                                <div className="col-span-full text-center py-8 bg-gray-50 rounded-3xl border-2 border-dashed border-gray-100">
                                  <p className="text-xs font-bold text-gray-400">Nenhuma pregação registrada.</p>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="space-y-4 pt-4 border-t border-gray-50">
                            <h4 className="font-bold text-gray-900">Informações Adicionais</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Telefone (WhatsApp)</label>
                                <input 
                                  type="text" 
                                  value={profileFormData.phone || ''}
                                  onChange={(e) => setProfileFormData(prev => ({ ...prev, phone: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                  placeholder="(00) 00000-0000"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Data de Nascimento</label>
                                <input 
                                  type="date" 
                                  value={profileFormData.birthDate ? (formatDateToDb(profileFormData.birthDate) || '') : ''}
                                  onChange={(e) => setProfileFormData(prev => ({ ...prev, birthDate: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Instagram</label>
                                <input 
                                  type="text" 
                                  value={profileFormData.instagram || ''}
                                  onChange={(e) => setProfileFormData(prev => ({ ...prev, instagram: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                  placeholder="@seu.instagram"
                                />
                              </div>
                            </div>

                            {userProfile && userProfile.role !== 'member' && (
                              <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Engajamento (Status)</label>
                                <select 
                                  value={profileFormData.status || 'frequente'}
                                  onChange={(e) => setProfileFormData(prev => ({ ...prev, status: e.target.value as any }))}
                                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-white font-bold"
                                >
                                  <option value="frequente">Frequente</option>
                                  <option value="flutuante">Flutuante</option>
                                  <option value="evadido">Evadido</option>
                                  <option value="desligado">Desligado</option>
                                </select>
                              </div>
                            )}
                            <div>
                              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Tipo de Membro</label>
                              <select 
                                value={profileFormData.memberType || 'obra'}
                                onChange={(e) => {
                                  const val = e.target.value as MemberType;
                                  let newLevel = profileFormData.formativeLevel;
                                  if (val === 'obra') newLevel = null;
                                  else if (val === 'CAL' && !FORMATIVE_LEVELS_CAL.includes(newLevel || '')) newLevel = 'P1';
                                  else if (val === 'CV' && !FORMATIVE_LEVELS_CV.includes(newLevel || '')) newLevel = 'D1';
                                  setProfileFormData(prev => ({ ...prev, memberType: val, formativeLevel: newLevel }));
                                }}
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-white font-bold"
                              >
                                <option value="obra">Obra</option>
                                <option value="CV">CV</option>
                                <option value="CAL">Cal</option>
                              </select>
                            </div>
                          </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              {(profileFormData.memberType === 'CAL' || profileFormData.memberType === 'obra' || profileFormData.memberType === 'CV') && (
                                <div>
                                  <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Nível Formativo</label>
                                  <select 
                                    value={profileFormData.formativeLevel || ''}
                                    onChange={(e) => setProfileFormData(prev => ({ ...prev, formativeLevel: e.target.value as FormativeLevel }))}
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-white"
                                  >
                                    <option value="">Selecione o nível</option>
                                    {(profileFormData.memberType === 'CV' ? FORMATIVE_LEVELS_CV : FORMATIVE_LEVELS_CAL).map(lvl => (
                                      <option key={lvl} value={lvl}>{lvl}</option>
                                    ))}
                                    {profileFormData.memberType === 'obra' && FORMATIVE_LEVELS_CV.map(lvl => (
                                      <option key={lvl} value={lvl}>{lvl}</option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              <div className="flex items-end">
                                <button 
                                  onClick={handleSaveProfile}
                                  disabled={isUpdatingProfile}
                                  className="w-full px-6 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 disabled:opacity-50 transition-all shadow-lg flex items-center justify-center gap-2"
                                >
                                  {isUpdatingProfile ? (
                                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                  ) : (
                                    <> <Save size={18} /> Salvar Alterações </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-4 pt-6 border-t border-gray-50">
                            <h4 className="font-bold text-gray-900 flex items-center gap-2">
                              <Key className="w-5 h-5 text-indigo-600" />
                              Segurança e Senha
                            </h4>
                            <p className="text-xs text-gray-500 mb-2">
                              Defina uma senha para acessar sua conta em outros dispositivos sem precisar do e-mail.
                            </p>
                            <div className="flex flex-col sm:flex-row gap-3">
                              <input 
                                type="password" 
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                className="flex-1 px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                placeholder="Nova Senha (mín. 6 caracteres)"
                              />
                              <button 
                                onClick={handleChangePassword}
                                disabled={isChangingPassword || !newPassword}
                                className="px-6 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 disabled:opacity-50 disabled:grayscale transition-all shadow-md flex items-center justify-center gap-2"
                              >
                                {isChangingPassword ? (
                                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                ) : "Alterar Senha"}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                    {activeTab === 'codes' && ['admin', 'coordinator', 'regional_coordinator'].includes(userProfile.role) && (
                    <div className="space-y-12">
                    <AccessCodesView 
                      codes={accessCodes.filter(c => 
                        userProfile.role === 'admin' || 
                        (userProfile.role === 'regional_coordinator' && (c.regional === userProfile.regional || missions.find(m => m.id === c.missionId)?.regional === userProfile.regional)) ||
                        c.missionId === userProfile.missionId
                      )}
                      missions={missionsView.filter(m => userProfile.role === 'admin' || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional) || m.id === userProfile.missionId)}
                      groups={allGroups}
                      onAdd={() => setIsModalOpen('accessCode')}
                      onDelete={(id) => handleDelete('access_codes', id)}
                      isAdmin={['admin', 'regional_coordinator', 'coordinator'].includes(userProfile.role)}
                    />
                    <ConvitesCargoLista
                      convites={convites}
                      onRevogar={handleRevogarConvite}
                      podeRevogar={['admin', 'regional_coordinator', 'coordinator'].includes(userProfile.role)}
                    />
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </main>
          </div>

          <AnimatePresence>
            {isModalOpen === 'member' && (
              <AddMemberModal 
                editingItem={editingItem}
                onClose={() => { setIsModalOpen(null); setEditingItem(null); }} 
                onSave={async (data) => {
                  try {
                    const sanitized = sanitizeData(data);
                    const targetMissionId = data.missionId || userProfile.missionId || '';
                    const targetMission = missions.find(m => m.id === targetMissionId);
                    const regional = targetMission?.regional || userProfile?.regional || '';
                    
                    const joinedAtFinal = (data.joinedAt && safeToDate(data.joinedAt)?.toISOString()) || (editingItem?.joinedAt ? safeToDate(editingItem.joinedAt)?.toISOString() : new Date().toISOString()) || null;
                    
                    const payload: any = {
                      name: (sanitized.name || sanitized.displayName || '').trim(),
                      phone: sanitized.phone || null,
                      mission_id: targetMissionId || null,
                      group_id: data.groupId || userProfile.groupId || null,
                      ministry_id: data.ministryId || null,
                      birth_date: formatDateToDb(data.birthDate),
                      joined_at: joinedAtFinal,
                      regional,
                      status: mapStatusToDb(sanitized.status),
                      type: mapMemberTypeToDb(data.type),
                      formative_level: data.formativeLevel || null,
                      instagram: sanitized.instagram || null
                    };

                    if (editingItem && editingItem.id) {
                      const { error } = await supabase.from('members').update(payload).eq('id', editingItem.id);
                      if (error) throw error;

                      // Only attempt to sync with profiles if the user role/id matches or if it's a system user
                      // We can check if a profile exists first or just ignore errors here
                      try {
                        const { data: profileExists } = await supabase.from('profiles').select('id').eq('id', editingItem.id).single();
                        if (profileExists) {
                          await supabase.from('profiles').update({
                            display_name: payload.name,
                            phone: payload.phone,
                            birth_date: payload.birth_date,
                            regional: payload.regional,
                            mission_id: payload.mission_id || null,
                            group_id: payload.group_id || null,
                            member_type: payload.type,
                            formative_level: payload.formative_level
                          }).eq('id', editingItem.id);
                        }
                      } catch (pErr) {
                        // Ignore profile sync errors if profile doesn't exist
                        console.warn("Profile sync skipped or failed:", pErr);
                      }
                      
                      setSuccessMessage("Membro atualizado com sucesso!");
                    } else {
                      const { error } = await supabase.from('members').insert([payload]);
                      if (error) throw error;
                      setSuccessMessage("Membro cadastrado com sucesso!");
                    }
                    refreshData();
                    setIsModalOpen(null);
                    setEditingItem(null);
                  } catch (err: any) {
                    console.error("Member save error:", err);
                    setError("Erro ao salvar membro: " + (err.message || String(err)));
                  }
                }}
                groups={allGroups.filter(g => userProfile.role === 'admin' || g.regional === userProfile.regional || missions.find(m => m.id === g.missionId)?.regional === userProfile.regional)}
                missions={missionsView.filter(m => userProfile.role === 'admin' || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional))}
                isAdmin={userProfile.role === 'admin' || userProfile.role === 'regional_coordinator'}
                userProfile={userProfile}
              />
            )}
            {isModalOpen === 'meeting' && (
              <AddMeetingModal 
                initialData={editingItem || undefined}
                groups={allGroups}
                missions={missionsView}
                isAdmin={userProfile.role === 'admin' || userProfile.role === 'regional_coordinator' || userProfile.role === 'coordinator'}
                userProfile={userProfile}
                users={allUsers}
                onClose={() => { setIsModalOpen(null); setEditingItem(null); }} 
                onSave={async (data) => {
                  try {
                    if (!data) throw new Error("Dados da reunião ausentes.");
                    const sanitized = sanitizeData(data);
                    const targetGroupId = (data.type === 'assembleia' || !data.groupId) ? null : data.groupId;
                    const targetGroup = allGroups.find(g => g.id === targetGroupId);
                    const targetMissionId = data.missionId || targetGroup?.missionId || userProfile.missionId || null;
                    const targetMission = missions.find(m => m.id === targetMissionId);
                    const missionIdFinal = targetMissionId === '' ? null : targetMissionId;
                    const regional = targetMission?.regional || userProfile?.regional || '';

                    const payload: any = {
                      theme: (sanitized.theme || '').trim(),
                      type: sanitized.type,
                      mission_id: missionIdFinal || null,
                      group_id: targetGroupId || null,
                      ministry_id: data.ministryId || null,
                      regional: regional || userProfile?.regional || '',
                      date: (data.date && safeToDate(data.date)?.toISOString()) || new Date().toISOString(),
                      preacher: (sanitized.preacher || '').trim(),
                      preacher_id: data.preacherId || null,
                      description: (sanitized.description || '').trim(),
                      links: data.links || [],
                      video_urls: data.videoUrls || []
                    };

                    if (editingItem && editingItem.id) {
                      const { error } = await supabase.from('meetings').update(payload).eq('id', editingItem.id);
                      if (error) throw error;
                      setSuccessMessage("Reunião atualizada com sucesso!");
                    } else {
                      const { error } = await supabase.from('meetings').insert([{ ...payload, attendance: [] }]);
                      if (error) throw error;
                      setSuccessMessage("Novo encontro criado com sucesso!");
                    }
                    refreshData();
                    setIsModalOpen(null);
                    setEditingItem(null);
                  } catch (err: any) {
                    console.error("Meeting save error:", err);
                    setError("Erro ao salvar reunião: " + (err.message || "Erro desconhecido"));
                  }
                }}
              />
            )}
            {isModalOpen === 'communion' && (
              <AddCommunionModal 
                members={members.filter(m => {
                  const missionMatch = communionMissionFilter === 'all' || m.missionId === communionMissionFilter;
                  const groupMatch = !communionGroupFilter || m.groupId === communionGroupFilter || m.ministryId === communionGroupFilter;
                  return missionMatch && groupMatch;
                })}
                initialData={editingItem}
                onClose={() => { 
                  setIsModalOpen(null); 
                  setEditingItem(null); 
                  setCommunionMissionFilter('all'); 
                  setCommunionGroupFilter(null);
                }} 
                onSave={async (data) => {
                  try {
                    const sanitized = sanitizeData(data);
                    const targetMember = members.find(m => m.id === data.memberId);
                    const targetMissionId = targetMember?.missionId || userProfile.missionId || '';
                    const targetMission = missions.find(m => m.id === targetMissionId);
                    const regional = targetMission?.regional || '';
                    
                    const payload = {
                      ...sanitized,
                      member_id: data.memberId,
                      mission_id: targetMissionId,
                      group_id: targetMember?.groupId || userProfile.groupId || null,
                      regional,
                      ministry_id: targetMember?.ministryId || null,
                      date: (data.date && safeToDate(data.date)?.toISOString()) || new Date().toISOString()
                    };
                    delete payload.memberId; delete payload.missionId; delete payload.groupId; delete payload.ministryId;

                    if (editingItem && editingItem.id) {
                      const { error } = await supabase.from('communions').update(payload).eq('id', editingItem.id);
                      if (error) throw error;
                      setSuccessMessage("Comunhão atualizada com sucesso!");
                    } else {
                      const { error } = await supabase.from('communions').insert([payload]);
                      if (error) throw error;
                      setSuccessMessage("Comunhão registrada com sucesso!");
                    }
                    refreshData();
                    setIsModalOpen(null);
                    setEditingItem(null);
                    setCommunionMissionFilter('all');
                    setCommunionGroupFilter(null);
                  } catch (err: any) {
                    console.error("Communion save error:", err);
                    setError("Erro ao salvar comunhão.");
                  }
                }}
              />
            )}
            {isModalOpen === 'group' && (
              <AddGroupModal 
                initialData={editingItem}
                missions={missionsView.filter(m => 
                  userProfile.role === 'admin' || 
                  (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional) ||
                  (userProfile.role === 'coordinator' && m.id === userProfile.missionId)
                )}
                users={allUsers.filter(u => 
                  userProfile.role === 'admin' || 
                  u.regional === userProfile.regional || 
                  (userProfile.role === 'coordinator' && u.missionId === userProfile.missionId) ||
                  missions.find(m => m.id === u.missionId)?.regional === userProfile.regional
                )}
                userProfile={userProfile}
                onClose={() => { setIsModalOpen(null); setEditingItem(null); }} 
                onSave={async (name, missionId, type, leaderId, leaderRole) => {
                  try {
                    const targetMission = missions.find(m => m.id === missionId);
                    const regional = targetMission?.regional || '';

                    if (editingItem && editingItem.id) {
                      const { error } = await supabase.from('groups').update({ name, mission_id: missionId, regional, type, leader_id: leaderId, leader_role: leaderRole }).eq('id', editingItem.id);
                      if (error) throw error;
                    } else {
                      await handleCreateGroup(name, missionId, regional, type, leaderId, leaderRole);
                    }
                    refreshData();
                    setIsModalOpen(null);
                    setEditingItem(null);
                  } catch (err: any) {
                    console.error("Group save error:", err);
                    setError("Erro ao salvar grupo.");
                  }
                }}
              />
            )}

            {isModalOpen === 'accessCode' && (
              <NovoConviteModal
                onClose={() => setIsModalOpen(null)}
                onCreated={fetchConvites}
                missions={missionsView}
                userProfile={userProfile}
              />
            )}
            <Modal
              open={isModalOpen === 'join'}
              onClose={() => { setIsModalOpen(null); setPendingJoin(null); }}
              title={!pendingJoin ? 'Vincular Novo Grupo' : 'Nível Formativo'}
              footer={
                <button type="button" className="sh-btn sh-btn-secondary" onClick={() => { setIsModalOpen(null); setPendingJoin(null); }}>
                  Cancelar
                </button>
              }
            >
                  {!pendingJoin ? (
                    <>
                      <div className="text-center mb-8">
                        <div className="w-16 h-16 bg-indigo-100 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
                          <Key className="w-8 h-8" />
                        </div>
                        <p className="text-gray-500">Insira o código recebido para se afiliar a um novo grupo ou cargo.</p>
                      </div>
                      <div className="space-y-6">
                        <div>
                          <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Código de Acesso</label>
                          <input 
                            type="text"
                            maxLength={9}
                            value={joinCodeInput}
                            className="w-full px-6 py-4 text-center text-2xl font-bold tracking-[0.3em] rounded-2xl border-2 border-gray-100 focus:border-indigo-600 focus:ring-4 focus:ring-indigo-50 outline-none transition-all uppercase"
                            placeholder="ABCD-EFGH"
                            autoFocus
                            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                            onKeyDown={(e) => { if (e.key === 'Enter' && joinCodeInput.replace(/[^A-Za-z0-9]/g, '').length >= 6) handleJoinGroup(joinCodeInput); }}
                          />
                        </div>
                        <button
                          type="button"
                          className="sh-btn sh-btn-primary w-full"
                          disabled={joinCodeInput.replace(/[^A-Za-z0-9]/g, '').length < 6 || isLoggingIn}
                          onClick={() => handleJoinGroup(joinCodeInput)}
                        >
                          Entrar com o código
                        </button>
                        <p className="text-xs text-gray-400 text-center">
                          Códigos antigos têm 6 caracteres; os novos, por cargo, têm 8 (com ou sem hífen).
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-center mb-8">
                        <div className="w-16 h-16 bg-purple-100 text-purple-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
                          <GraduationCap className="w-8 h-8" />
                        </div>
                        <p className="text-gray-500">Você está entrando na célula <b>{pendingJoin.group.name}</b>. Como membro de comunidade, selecione seu nível formativo.</p>
                      </div>
                      <div className="space-y-6">
                        <div>
                          <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Selecione seu Nível</label>
                          <select 
                            className="w-full px-6 py-4 rounded-2xl border-2 border-gray-100 focus:border-indigo-600 outline-none transition-all"
                            onChange={(e) => {
                              if (e.target.value) {
                                handleJoinGroup(pendingJoin.group.joinCode || pendingJoin.codeData?.code || '', e.target.value as FormativeLevel);
                              }
                            }}
                          >
                            <option value="">Selecionar...</option>
                            {['P1', 'P2', 'D1', 'D2', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'Definitivo'].map(level => (
                              <option key={level} value={level}>{level}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </>
                  )}
            </Modal>
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

// --- Sub-views ---

const AttentionPanel = ({ upcoming, staleGroups, evaded }: {
  upcoming: { id: string, theme: string, date: number, groupName?: string }[],
  staleGroups: { id: string, name: string, last: number, missionName?: string }[],
  evaded: { id: string, name: string, groupName?: string }[]
}) => {
  const MAX = 5;
  const cards = [
    {
      key: 'upcoming',
      title: 'Reuniões nos próximos 7 dias',
      icon: Calendar,
      tone: 'text-indigo-600',
      bg: 'bg-indigo-50',
      count: upcoming.length,
      empty: 'Nenhuma reunião marcada para esta semana.',
      items: upcoming.slice(0, MAX).map(u => ({
        id: u.id,
        title: u.theme,
        sub: `${format(new Date(u.date), "dd/MM (EEE)", { locale: ptBR })}${u.groupName ? ' · ' + u.groupName : ''}`
      }))
    },
    {
      key: 'stale',
      title: 'Grupos sem reunião há mais de 30 dias',
      icon: AlertCircle,
      tone: 'text-amber-600',
      bg: 'bg-amber-50',
      count: staleGroups.length,
      empty: 'Todos os grupos tiveram reunião no último mês.',
      items: staleGroups.slice(0, MAX).map(g => ({
        id: g.id,
        title: g.name,
        sub: `${g.last ? 'Última reunião em ' + format(new Date(g.last), 'dd/MM/yyyy') : 'Nunca teve reunião'}${g.missionName ? ' · ' + g.missionName : ''}`
      }))
    },
    {
      key: 'evaded',
      title: 'Membros evadidos',
      icon: Users,
      tone: 'text-orange-600',
      bg: 'bg-orange-50',
      count: evaded.length,
      empty: 'Nenhum membro evadido.',
      items: evaded.slice(0, MAX).map(m => ({
        id: m.id,
        title: m.name,
        sub: m.groupName || 'Sem grupo'
      }))
    }
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {cards.map(card => (
        <div key={card.key} className="bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 ${card.bg} ${card.tone} rounded-xl flex items-center justify-center shrink-0`}>
                <card.icon className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-black text-gray-900 leading-tight">{card.title}</h3>
            </div>
            <span className={`text-3xl font-black tracking-tighter ${card.count > 0 && card.key !== 'upcoming' ? card.tone : 'text-gray-900'}`}>{card.count}</span>
          </div>
          {card.items.length === 0 ? (
            <p className="text-xs text-gray-400 font-medium">{card.empty}</p>
          ) : (
            <ul className="space-y-3">
              {card.items.map(item => (
                <li key={item.id} className="min-w-0">
                  <p className="text-sm font-black text-gray-900 truncate">{item.title}</p>
                  <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest truncate">{item.sub}</p>
                </li>
              ))}
              {card.count > MAX && (
                <li className="text-[10px] text-gray-400 font-black uppercase tracking-widest">+ {card.count - MAX} outros</li>
              )}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
};

// ===== Integração PA (Tarefa 08) — somente leitura, via servidor =====
type PaMissionPlan = {
  mission_name: string;
  wop_mission_id: string | null;
  goals: number;
  actions_total: number;
  tasks_total: number;
  tasks_done: number;
  tasks_blocked: number;
  tasks_overdue: number;
  pct_done: number | null;
};

function PaPlanningCard() {
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [rows, setRows] = useState<PaMissionPlan[]>([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch('/api/integrations/pa/indicators', {
          headers: { Authorization: `Bearer ${session?.access_token}` }
        });
        const body = await res.json().catch(() => null);
        if (!alive) return;
        if (!body) setHidden(true);
        else if (res.ok) {
          setYear(body.year ?? null);
          setRows(Array.isArray(body.missions) ? body.missions : []);
        } else if (res.status === 403 || res.status === 503 || res.status === 404) setHidden(true);
        else setError(body.error || 'Não foi possível consultar o PA.');
      } catch {
        if (alive) setHidden(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  if (hidden) return null;

  return (
    <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm space-y-4">
      <div>
        <h3 className="text-lg font-black text-gray-900 tracking-tight">Planejamento (PA Shalom)</h3>
        <p className="text-xs font-bold text-gray-400">Metas, ações e tarefas por missão{year ? ` em ${year}` : ''}</p>
      </div>
      {loading && <p className="text-xs font-bold text-gray-400">Carregando dados do PA…</p>}
      {error && <p className="text-xs font-bold text-amber-600">{error}</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="text-xs font-bold text-gray-400">Nenhuma missão do PA corresponde às suas missões no Wop (o vínculo é pelo nome da missão).</p>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-gray-400">
                <th className="py-2 pr-4 font-black">Missão</th>
                <th className="py-2 pr-4 font-black text-right">Metas</th>
                <th className="py-2 pr-4 font-black text-right">Ações</th>
                <th className="py-2 pr-4 font-black text-right">Tarefas feitas</th>
                <th className="py-2 pr-4 font-black text-right">Atrasadas</th>
                <th className="py-2 font-black text-right">Impedidas</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.mission_name} className="border-t border-gray-50">
                  <td className="py-2 pr-4 font-bold text-gray-700">
                    {r.mission_name}
                    {!r.wop_mission_id && <span className="ml-2 text-[9px] font-black uppercase text-amber-600">sem missão no Wop</span>}
                  </td>
                  <td className="py-2 pr-4 text-right font-bold text-gray-600">{r.goals}</td>
                  <td className="py-2 pr-4 text-right font-bold text-gray-600">{r.actions_total}</td>
                  <td className="py-2 pr-4 text-right font-black text-indigo-600">
                    {r.pct_done == null ? '—' : `${r.tasks_done}/${r.tasks_total} (${r.pct_done}%)`}
                  </td>
                  <td className={`py-2 pr-4 text-right font-bold ${r.tasks_overdue > 0 ? 'text-rose-600' : 'text-gray-600'}`}>{r.tasks_overdue}</td>
                  <td className={`py-2 text-right font-bold ${r.tasks_blocked > 0 ? 'text-amber-600' : 'text-gray-600'}`}>{r.tasks_blocked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ===== Integração PO (Tarefa 09) — somente leitura, via servidor =====
type PoMissionBudget = {
  mission_name: string;
  regional_name: string | null;
  wop_mission_id: string | null;
  revenue_planned: number;
  revenue_actual: number;
  expense_planned: number;
  expense_actual: number;
  events: number;
};

const poBrl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function PoBudgetCard() {
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<PoMissionBudget[]>([]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch(`/api/integrations/po/budget?year=${year}`, {
          headers: { Authorization: `Bearer ${session?.access_token}` }
        });
        const body = await res.json().catch(() => null);
        if (!alive) return;
        if (!body) setHidden(true);
        else if (res.ok) setRows(Array.isArray(body.missions) ? body.missions : []);
        else if (res.status === 403 || res.status === 503 || res.status === 404) setHidden(true);
        else setError(body.error || 'Não foi possível consultar o PO.');
      } catch {
        if (alive) setHidden(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [year]);

  if (hidden) return null;

  const thisYear = new Date().getFullYear();
  const yearOptions = [thisYear - 1, thisYear, thisYear + 1];

  return (
    <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-gray-900 tracking-tight">Orçamento (PO Shalom)</h3>
          <p className="text-xs font-bold text-gray-400">Receitas e despesas dos eventos por missão em {year}</p>
        </div>
        <select value={year} onChange={e => setYear(Number(e.target.value))} className="text-xs font-bold px-2 py-1 rounded-lg border border-gray-200 bg-white">
          {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      {loading && <p className="text-xs font-bold text-gray-400">Carregando dados do PO…</p>}
      {error && <p className="text-xs font-bold text-amber-600">{error}</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="text-xs font-bold text-gray-400">Nenhuma missão do PO corresponde às suas missões no Wop (o vínculo é pelo nome da missão).</p>
      )}
      {!loading && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-gray-400">
                <th className="py-2 pr-4 font-black">Missão</th>
                <th className="py-2 pr-4 font-black text-right">Receita prevista</th>
                <th className="py-2 pr-4 font-black text-right">Receita realizada</th>
                <th className="py-2 pr-4 font-black text-right">Despesa prevista</th>
                <th className="py-2 pr-4 font-black text-right">Despesa realizada</th>
                <th className="py-2 font-black text-right">Resultado realizado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const resultado = r.revenue_actual - r.expense_actual;
                return (
                  <tr key={r.mission_name} className="border-t border-gray-50">
                    <td className="py-2 pr-4 font-bold text-gray-700">
                      {r.mission_name}
                      {!r.wop_mission_id && <span className="ml-2 text-[9px] font-black uppercase text-amber-600">sem missão no Wop</span>}
                    </td>
                    <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.revenue_planned)}</td>
                    <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.revenue_actual)}</td>
                    <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.expense_planned)}</td>
                    <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.expense_actual)}</td>
                    <td className={`py-2 text-right font-black ${resultado < 0 ? 'text-rose-600' : 'text-indigo-600'}`}>{poBrl(resultado)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[10px] font-bold text-gray-400">Só totais por missão; sem lançamentos individuais nem dados de pessoas.</p>
    </div>
  );
}

// ===== Integração Benfeitor da Paz (Tarefa 10) — somente leitura, via servidor =====
type BenfeitorMissionRow = {
  mission_name: string;
  regional_name: string | null;
  wop_mission_id: string | null;
  cal_obra_meta: number;
  cal_obra_realizado: number;
  benfeitor_meta: number;
  benfeitor_realizado: number;
  benfeitores_ativos: number;
  lancamentos: number;
};

const benPct = (done: number, goal: number) => (goal > 0 ? `${Math.round((done / goal) * 100)}%` : '—');

function BenfeitorProvidenciaCard() {
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [untilMonth, setUntilMonth] = useState<number>(12);
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<BenfeitorMissionRow[]>([]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch(`/api/integrations/benfeitor/providencia?year=${year}`, {
          headers: { Authorization: `Bearer ${session?.access_token}` }
        });
        const body = await res.json().catch(() => null);
        if (!alive) return;
        if (!body) setHidden(true);
        else if (res.ok) {
          setRows(Array.isArray(body.missions) ? body.missions : []);
          setUntilMonth(Number(body.until_month) || 12);
        } else if (res.status === 403 || res.status === 503 || res.status === 404) setHidden(true);
        else setError(body.error || 'Não foi possível consultar o Benfeitor da Paz.');
      } catch {
        if (alive) setHidden(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [year]);

  if (hidden) return null;

  const thisYear = new Date().getFullYear();
  const yearOptions = [thisYear - 1, thisYear];
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  return (
    <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-gray-900 tracking-tight">Providência (Benfeitor da Paz)</h3>
          <p className="text-xs font-bold text-gray-400">Meta × realizado de janeiro a {meses[untilMonth - 1] || 'dez'} de {year}</p>
        </div>
        <select value={year} onChange={e => setYear(Number(e.target.value))} className="text-xs font-bold px-2 py-1 rounded-lg border border-gray-200 bg-white">
          {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      {loading && <p className="text-xs font-bold text-gray-400">Carregando dados do Benfeitor da Paz…</p>}
      {error && <p className="text-xs font-bold text-amber-600">{error}</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="text-xs font-bold text-gray-400">Nenhuma missão do Benfeitor da Paz corresponde às suas missões no Wop (o vínculo é pelo nome da missão).</p>
      )}
      {!loading && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-gray-400">
                <th className="py-2 pr-4 font-black">Missão</th>
                <th className="py-2 pr-4 font-black text-right">CAL/OBRA meta</th>
                <th className="py-2 pr-4 font-black text-right">CAL/OBRA recebido</th>
                <th className="py-2 pr-4 font-black text-right">%</th>
                <th className="py-2 pr-4 font-black text-right">Benfeitor meta</th>
                <th className="py-2 pr-4 font-black text-right">Benfeitor realizado</th>
                <th className="py-2 pr-4 font-black text-right">%</th>
                <th className="py-2 font-black text-right">Benfeitores ativos</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.mission_name} className="border-t border-gray-50">
                  <td className="py-2 pr-4 font-bold text-gray-700">
                    {r.mission_name}
                    {!r.wop_mission_id && <span className="ml-2 text-[9px] font-black uppercase text-amber-600">sem missão no Wop</span>}
                  </td>
                  <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.cal_obra_meta)}</td>
                  <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.cal_obra_realizado)}</td>
                  <td className="py-2 pr-4 text-right font-black text-indigo-600">{benPct(r.cal_obra_realizado, r.cal_obra_meta)}</td>
                  <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.benfeitor_meta)}</td>
                  <td className="py-2 pr-4 text-right font-bold text-gray-600">{poBrl(r.benfeitor_realizado)}</td>
                  <td className="py-2 pr-4 text-right font-black text-indigo-600">{benPct(r.benfeitor_realizado, r.benfeitor_meta)}</td>
                  <td className="py-2 text-right font-bold text-gray-600">{r.benfeitores_ativos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[10px] font-bold text-gray-400">Só totais por missão; sem nomes, contatos nem lançamentos individuais.</p>
    </div>
  );
}

const Dashboard = ({ members, meetings, communions, isAdmin, group, allGroups, missions, role, userProfile, handleExportExcel }: { 
  members: Member[], 
  meetings: Meeting[], 
  communions: Communion[], 
  isAdmin: boolean,
  group: Group | null,
  allGroups: Group[],
  missions: Mission[],
  role: UserRole,
  userProfile: UserProfile,
  handleExportExcel: () => void
}) => {
  // Initialize selectedMissionId based on user role
  const [selectedRegional, setSelectedRegional] = useState<string>(
    isAdmin ? 'all' : (userProfile.regional || 'all')
  );
  const [selectedMissionId, setSelectedMissionId] = useState<string>(
    isAdmin ? 'all' : (userProfile.missionId || 'all')
  );
  const [startMonth, setStartMonth] = useState<string>(format(subMonths(new Date(), 1), 'yyyy-MM'));
  const [endMonth, setEndMonth] = useState<string>(format(new Date(), 'yyyy-MM'));
  const [communionType, setCommunionType] = useState<'grupo' | 'celula'>('grupo');
  const [growthFull, setGrowthFull] = useState(false);

  // If user is not admin, force their filters
  const currentRegional = isAdmin ? selectedRegional : (userProfile.regional || 'all');
  const currentMissionId = (isAdmin || userProfile.role === 'regional_coordinator') ? selectedMissionId : (userProfile.missionId || 'all');

  const regionals = Array.from(new Set(missions.map(m => m.regional).filter(Boolean))) as string[];

  const getGroupType = (groupId: string | undefined) => {
    if (!groupId) return null;
    return allGroups.find(g => g.id === groupId)?.type;
  };

  const missionsInRegional = missions.filter(m => currentRegional === 'all' || m.regional === currentRegional);
  const missionIdsInRegional = missionsInRegional.map(m => m.id);

  const filteredMembers = members.filter(m => {
    if (currentMissionId !== 'all') {
      if (m.missionId !== currentMissionId) return false;
    } else if (currentRegional !== 'all') {
      const mission = missions.find(miss => miss.id === m.missionId);
      if (mission?.regional !== currentRegional && m.regional !== currentRegional) return false;
    }
    
    if (isAdmin || userProfile.role === 'coordinator' || userProfile.role === 'regional_coordinator') return true;
    return m.groupId === userProfile.groupId || m.ministryId === userProfile.groupId;
  });
  
  const filteredMeetings = meetings.filter(m => {
    if (currentMissionId !== 'all') {
      if (m.missionId !== currentMissionId) return false;
    } else if (currentRegional !== 'all') {
      const mission = missions.find(miss => miss.id === m.missionId);
      if (mission?.regional !== currentRegional && m.regional !== currentRegional) return false;
    }
    
    if (isAdmin || userProfile.role === 'coordinator' || userProfile.role === 'regional_coordinator') return true;
    return (
      m.groupId === userProfile.groupId || 
      m.ministryId === userProfile.groupId || 
      m.preacherId === userProfile.uid ||
      ((!m.groupId || m.groupId === '') && m.type === 'assembleia')
    );
  });
  
  const filteredCommunions = communions.filter(c => {
    let mId = c.missionId;
    if (!mId) {
      const group = allGroups.find(g => g.id === c.groupId || g.id === c.ministryId);
      mId = group?.missionId;
    }
    if (!mId) {
      const member = members.find(m => m.id === c.memberId);
      mId = member?.missionId;
    }

    if (currentMissionId !== 'all') {
      if (mId !== currentMissionId) return false;
    } else if (currentRegional !== 'all') {
      const mission = missions.find(miss => miss.id === mId);
      if (mission?.regional !== currentRegional && c.regional !== currentRegional) return false;
    }

    if (isAdmin || userProfile.role === 'coordinator' || userProfile.role === 'regional_coordinator') return true;
    return c.groupId === userProfile.groupId || c.ministryId === userProfile.groupId;
  });

  const activeStatuses: MemberStatus[] = ['frequente', 'flutuante', 'evadido'];
  const obraMembers = filteredMembers.filter(m => m.status !== 'desligado');
  const activeMembersCount = filteredMembers.filter(m => activeStatuses.includes(m.status)).length;
  
  const newMembersInPeriod = obraMembers.filter(m => {
    if (!m.joinedAt) return false;
    const joinedMonth = format(safeToDate(m.joinedAt)!, 'yyyy-MM');
    return joinedMonth >= startMonth && joinedMonth <= endMonth;
  });

  const getAverageAttendance = () => {
    const meetingsInPeriod = filteredMeetings.filter(m => {
      const d = safeToDate(m.date);
      if (!d) return false;
      const mMonth = format(d, 'yyyy-MM');
      return mMonth >= startMonth && mMonth <= endMonth;
    });
    if (meetingsInPeriod.length === 0) return "0%";

    // Cada reunião espera apenas os membros ativos do seu grupo/ministério
    // (reunião sem grupo, como assembleia, espera todos os ativos do filtro).
    const activeInScope = filteredMembers.filter(mem => activeStatuses.includes(mem.status));
    let attended = 0;
    let possible = 0;
    for (const m of meetingsInPeriod) {
      const target = m.groupId || m.ministryId;
      const audience = target
        ? activeInScope.filter(mem => mem.groupId === target || mem.ministryId === target)
        : activeInScope;
      if (audience.length === 0) continue;
      const audienceIds = new Set(audience.map(mem => mem.id));
      possible += audience.length;
      attended += (m.attendance || []).filter(id => audienceIds.has(id)).length;
    }
    if (possible === 0) return "0%";
    return `${((attended / possible) * 100).toFixed(1)}%`;
  };

  const getMonthsInRange = (start: string, end: string) => {
    const months = [];
    try {
      let current = parse(start, 'yyyy-MM', new Date());
      const last = parse(end, 'yyyy-MM', new Date());
      while (current <= last) {
        months.push(format(current, 'yyyy-MM'));
        current = addMonths(current, 1);
      }
    } catch (e) {
      console.error("Error parsing months range", e);
    }
    return months;
  };

  // Calculate % of members who had communion in the selected period (Unique Participation Rate)
  const getCommunionStats = (mems: Member[]) => {
    const activeMems = mems.filter(m => activeStatuses.includes(m.status));
    if (activeMems.length === 0) return { percentage: "0.0", count: 0, total: 0 };
    
    const contributors = new Set(
      filteredCommunions
        .filter(c => {
          const d = safeToDate(c.date);
          const cMonth = c.month || (d ? format(d, 'yyyy-MM') : null);
          return cMonth && cMonth >= startMonth && cMonth <= endMonth && mems.some(m => m.id === c.memberId);
        })
        .map(c => c.memberId)
    ).size;

    const percentage = (contributors / activeMems.length) * 100;

    return { 
      percentage: percentage.toFixed(1), 
      count: contributors,
      total: activeMems.length
    };
  };

  const communionStatsTotal = getCommunionStats(filteredMembers);
  const communionStatsGO = getCommunionStats(filteredMembers.filter(m => getGroupType(m.groupId) === 'grupo' || getGroupType(m.ministryId) === 'grupo'));
  const communionStatsCelula = getCommunionStats(filteredMembers.filter(m => getGroupType(m.groupId) === 'celula' || getGroupType(m.ministryId) === 'celula'));

  // Detailed breakdown logic
  const detailedBreakdown = currentMissionId === 'all'
    ? missions
        .filter(m => currentRegional === 'all' || m.regional === currentRegional)
        .map(m => {
        const missionMembers = members.filter(mem => mem.missionId === m.id);
        const typeMems = missionMembers.filter(mem => getGroupType(mem.groupId) === communionType || getGroupType(mem.ministryId) === communionType);
        const stats = getCommunionStats(typeMems);
        return {
          id: m.id,
          name: m.name,
          percentage: parseFloat(stats.percentage),
          contributors: stats.count,
          total: stats.total
        };
      })
    : allGroups
        .filter(g => g.missionId === currentMissionId && g.type === communionType)
        .map(g => {
          const groupMembers = members.filter(mem => mem.groupId === g.id || mem.ministryId === g.id);
          const stats = getCommunionStats(groupMembers);
          return {
            id: g.id,
            name: g.name,
            percentage: parseFloat(stats.percentage),
            contributors: stats.count,
            total: stats.total
          };
        });

  // Line chart data: Members count over time (últimos 6 meses ou todo o período registrado, ao clicar)
  const growthMonthsCount = (() => {
    if (!growthFull) return 6;
    const nowD = new Date();
    let earliest: Date | null = null;
    for (const m of filteredMembers) {
      const jd = safeToDate(m.joinedAt);
      if (jd && (!earliest || jd < earliest)) earliest = jd;
    }
    if (!earliest) return 6;
    const n = (nowD.getFullYear() - earliest.getFullYear()) * 12 + (nowD.getMonth() - earliest.getMonth()) + 1;
    return Math.min(Math.max(n, 6), 120);
  })();
  const lineChartData = Array.from({ length: growthMonthsCount }).map((_, i) => {
    const d = subMonths(new Date(), growthMonthsCount - 1 - i);
    const monthStr = format(d, 'yyyy-MM');
    const label = growthFull ? format(d, "MMM/yy", { locale: ptBR }) : format(d, 'MMM', { locale: ptBR });
    
    // For this demo, we'll filter members who joined before or during this month
    // In a real app, you'd track historical status
    // Conta quem já tinha entrado até o mês e ainda não tinha saído (quem sai no mês já não conta nele,
    // como no Resumo da Planilha da Providência). Sem data de saída, "desligado" fica de fora de todos os meses.
    const count = filteredMembers.filter(m => {
      const leftDate = safeToDate(m.leftAt);
      if (leftDate ? format(leftDate, 'yyyy-MM') <= monthStr : m.status === 'desligado') return false;
      const joinedDate = safeToDate(m.joinedAt);
      if (!joinedDate) return true; // Show members with missing dates
      return format(joinedDate, 'yyyy-MM') <= monthStr;
    }).length;

    return { name: label, total: count };
  });

  // Bloco "Atenção": o que precisa de ação agora, dentro do escopo e dos filtros
  const isScopeWide = isAdmin || userProfile.role === 'coordinator' || userProfile.role === 'regional_coordinator';
  const scopedGroups = allGroups.filter(g => {
    if (currentMissionId !== 'all') {
      if (g.missionId !== currentMissionId) return false;
    } else if (currentRegional !== 'all') {
      if (!missionIdsInRegional.includes(g.missionId)) return false;
    }
    return isScopeWide || g.id === userProfile.groupId;
  });
  const nowTime = Date.now();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const DAY_MS = 24 * 60 * 60 * 1000;
  const upcomingMeetings = filteredMeetings
    .map(m => ({ meeting: m, time: safeToDate(m.date)?.getTime() || 0 }))
    .filter(x => x.time >= startOfToday.getTime() && x.time < startOfToday.getTime() + 7 * DAY_MS)
    .sort((x, y) => x.time - y.time);
  const staleGroups = scopedGroups
    .map(g => {
      const times = filteredMeetings
        .filter(m => m.groupId === g.id || m.ministryId === g.id)
        .map(m => safeToDate(m.date)?.getTime() || 0)
        .filter(t => t > 0 && t <= nowTime);
      return { group: g, last: times.length ? Math.max(...times) : 0 };
    })
    .filter(x => x.last === 0 || nowTime - x.last > 30 * DAY_MS)
    .sort((x, y) => x.last - y.last);
  const evadedMembers = filteredMembers.filter(m => m.status === 'evadido');

  const stats = [
    { label: 'Total de Membros', value: obraMembers.length, icon: Users, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'Membros Ativos', value: activeMembersCount, icon: TrendingUp, color: 'text-green-600', bg: 'bg-green-50' },
    { label: 'Novos (Obra+CV+Cal)', value: newMembersInPeriod.length, icon: Award, color: 'text-indigo-600', bg: 'bg-indigo-50' },
    { label: 'Frequência Média', value: getAverageAttendance(), icon: Calendar, color: 'text-purple-600', bg: 'bg-purple-50' },
  ];

  return (
    <div className="space-y-10 pb-10">
      <header className="flex flex-col sm:flex-row justify-between items-start gap-6">
        <div>
          <h2 className="text-4xl font-black text-gray-900 tracking-tighter flex items-center gap-4">
            <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-200">
              <LayoutDashboard className="w-7 h-7 text-white" />
            </div>
            Dashboard
          </h2>
          <p className="text-gray-500 font-medium mt-2">
            {isAdmin ? 'Visão geral de todas as missões e grupos.' : (
              userProfile.role === 'coordinator' 
                ? `Missão: ${missions.find(m => m.id === userProfile.missionId)?.name || '-'}`
                : (group ? `${group.type === 'ministério' ? 'Ministério' : 'Grupo'}: ${group.name}` : 'Acompanhamento do rebanho.')
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 w-full sm:w-auto">
          <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 group">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Início</span>
            <input 
              type="month"
              value={startMonth}
              onChange={(e) => setStartMonth(e.target.value)}
              className="text-sm font-black text-indigo-600 bg-transparent border-none focus:ring-0 cursor-pointer outline-none"
            />
          </div>
          <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 group">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Fim</span>
            <input 
              type="month"
              value={endMonth}
              onChange={(e) => setEndMonth(e.target.value)}
              className="text-sm font-black text-indigo-600 bg-transparent border-none focus:ring-0 cursor-pointer outline-none"
            />
          </div>
          {(isAdmin || userProfile.role === 'regional_coordinator') && (
            <div className="flex items-center gap-4">
              {isAdmin && (
                <select 
                  value={selectedRegional}
                  onChange={(e) => {
                    setSelectedRegional(e.target.value);
                    setSelectedMissionId('all');
                  }}
                  className="px-6 py-3 bg-white border border-gray-100 rounded-2xl font-black text-xs text-indigo-600 focus:ring-4 focus:ring-indigo-500/10 outline-none shadow-sm transition-all uppercase tracking-widest"
                >
                  <option value="all">Regionais</option>
                  {regionals.map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              )}
              <select 
                value={selectedMissionId}
                onChange={(e) => setSelectedMissionId(e.target.value)}
                className="px-6 py-3 bg-white border border-gray-100 rounded-2xl font-black text-xs text-indigo-600 focus:ring-4 focus:ring-indigo-500/10 outline-none shadow-sm transition-all uppercase tracking-widest"
              >
                <option value="all">Missões</option>
                {missions
                  .filter(m => currentRegional === 'all' || m.regional === currentRegional)
                  .map(m => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
              </select>
            </div>
          )}
          <button 
            onClick={handleExportExcel}
            className="w-12 h-12 bg-white border border-gray-100 rounded-2xl flex items-center justify-center text-gray-600 hover:bg-gray-50 transition-all shadow-sm"
            title="Exportar Relatórios"
          >
            <Download className="w-5 h-5" />
          </button>
        </div>
      </header>

      <AttentionPanel
        upcoming={upcomingMeetings.map(x => ({ id: x.meeting.id, theme: x.meeting.theme, date: x.time, groupName: allGroups.find(g => g.id === (x.meeting.groupId || x.meeting.ministryId))?.name }))}
        staleGroups={staleGroups.map(x => ({ id: x.group.id, name: x.group.name, last: x.last, missionName: missions.find(m => m.id === x.group.missionId)?.name }))}
        evaded={evadedMembers.map(m => ({ id: m.id, name: m.name, groupName: allGroups.find(g => g.id === (m.groupId || m.ministryId))?.name }))}
      />

      {(isAdmin || role === 'coordinator' || role === 'regional_coordinator') && <BenfeitorSyncCard />}

      {(isAdmin || role === 'coordinator' || role === 'regional_coordinator') && <ComunhaoCard />}

      {/* 1. Member Distribution & Growth Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Distribution Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
          {/* Status Distribution */}
          <div className="bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 flex flex-col group relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 -mr-16 -mt-16 bg-indigo-600/5 rounded-full blur-2xl" />
            <h3 className="text-xl font-black text-gray-900 mb-6 relative z-10 flex items-center gap-3">
              <PieChart className="w-5 h-5 text-indigo-600" />
              Engajamento
            </h3>
            <div className="space-y-4 relative z-10 flex-1">
              {['frequente', 'flutuante', 'evadido'].map(status => {
                const count = filteredMembers.filter(m => m.status === status).length;
                const perc = filteredMembers.length > 0 ? (count / filteredMembers.length) * 100 : 0;
                const colors: any = {
                  frequente: 'bg-green-500',
                  flutuante: 'bg-yellow-500',
                  evadido: 'bg-orange-500'
                };
                return (
                  <div key={status} className="space-y-1.5">
                    <div className="flex justify-between text-[9px] font-black uppercase tracking-widest">
                      <span className="text-gray-400">
                        {status === 'frequente' ? 'Frequente' : status === 'flutuante' ? 'Flutuante' : 'Evadido'}
                      </span>
                      <span className="text-gray-900">{count}</span>
                    </div>
                    <div className="h-2 w-full bg-gray-50 rounded-full overflow-hidden border border-gray-100">
                      <motion.div 
                        initial={{ width: 0 }}
                        whileInView={{ width: `${perc}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: 1, ease: "easeOut" }}
                        className={`h-full ${colors[status]} shadow-sm`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Type Distribution */}
          <div className="bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 flex flex-col group relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 -mr-16 -mt-16 bg-pink-600/5 rounded-full blur-2xl" />
            <h3 className="text-xl font-black text-gray-900 mb-6 relative z-10 flex items-center gap-3">
              <Award className="w-5 h-5 text-pink-600" />
              Tipos de Membros
            </h3>
            <div className="space-y-4 relative z-10 flex-1">
              {['obra', 'CV', 'CAL'].map(type => {
                const count = filteredMembers.filter(m => m.type === type).length;
                const perc = filteredMembers.length > 0 ? (count / filteredMembers.length) * 100 : 0;
                const colors: any = {
                  obra: 'bg-indigo-500',
                  CV: 'bg-pink-500',
                  CAL: 'bg-blue-500'
                };
                return (
                  <div key={type} className="space-y-1.5">
                    <div className="flex justify-between text-[9px] font-black uppercase tracking-widest">
                      <span className="text-gray-400">
                        {type === 'obra' ? 'Obra' : type === 'CV' ? 'CV' : 'Cal'}
                      </span>
                      <span className="text-gray-900">{count}</span>
                    </div>
                    <div className="h-2 w-full bg-gray-50 rounded-full overflow-hidden border border-gray-100">
                      <motion.div 
                        initial={{ width: 0 }}
                        whileInView={{ width: `${perc}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: 1, ease: "easeOut" }}
                        className={`h-full ${colors[type]} shadow-sm`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Growth Chart Section */}
        <div className="bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-48 h-48 -mr-24 -mt-24 bg-indigo-600/5 rounded-full blur-3xl" />
          <div className="flex items-center justify-between mb-8 relative z-10 gap-3">
            <div>
              <h3 className="text-xl font-black text-gray-900 flex items-center gap-3">
                <TrendingUp className="w-5 h-5 text-indigo-600" />
                Crescimento Global
              </h3>
              <p className="text-gray-400 text-[9px] font-bold uppercase tracking-widest mt-1">
                Evolução Mensal (Obra + CV + Cal) · {growthFull ? 'Todo o período' : 'Últimos 6 meses'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGrowthFull(v => !v)}
              className="shrink-0 text-[10px] font-black uppercase tracking-widest text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-3 py-2 rounded-xl transition-colors"
            >
              {growthFull ? 'Últimos 6 meses' : 'Ver tudo'}
            </button>
          </div>
          <div
            className="h-[250px] w-full relative z-10"
            onDoubleClick={() => setGrowthFull(v => !v)}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={lineChartData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                <XAxis 
                  dataKey="name" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fill: '#9ca3af', fontSize: 10, fontWeight: 800 }}
                  dy={10}
                  interval={growthFull ? 'preserveStartEnd' : 0}
                  minTickGap={growthFull ? 24 : 5}
                />
                <YAxis 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fill: '#9ca3af', fontSize: 10, fontWeight: 800 }}
                />
                <Tooltip 
                  contentStyle={{ borderRadius: '1.5rem', border: 'none', boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.1)', padding: '1rem' }}
                />
                <Line 
                  type="monotone" 
                  dataKey="total" 
                  stroke="#6a2aa8" 
                  strokeWidth={4} 
                  dot={growthFull && growthMonthsCount > 12 ? false : { r: 6, fill: '#6a2aa8', strokeWidth: 2, stroke: '#fff' }}
                  activeDot={{ r: 8 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 2. High Level Stats (Bento Grid) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat, i) => (
          <motion.div 
            key={stat.label}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-gray-100 flex flex-col gap-4 hover:shadow-2xl hover:-translate-y-1 transition-all group relative overflow-hidden"
          >
            <div className={`absolute top-0 right-0 w-20 h-20 -mr-8 -mt-8 ${stat.bg} opacity-20 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700`} />
            <div className={`w-12 h-12 ${stat.bg} ${stat.color} rounded-xl flex items-center justify-center shadow-sm relative z-10`}>
              <stat.icon className="w-6 h-6" />
            </div>
            <div className="relative z-10">
              <p className="text-[9px] text-gray-400 font-black uppercase tracking-widest">{stat.label}</p>
              <p className="text-3xl font-black text-gray-900 mt-0.5 tracking-tighter">{stat.value}</p>
            </div>
          </motion.div>
        ))}
      </div>

      {/* 3. Communion Breakdown per Mission */}
      <div className="bg-white p-10 rounded-[3.5rem] shadow-sm border border-gray-100 relative overflow-hidden group mt-8">
        <div className="absolute top-0 right-0 w-64 h-64 -mr-32 -mt-32 bg-indigo-600/5 rounded-full blur-3xl" />
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-10 relative z-10 gap-6">
          <div>
            <h3 className="text-2xl font-black text-gray-900 flex items-center gap-3">
              <Heart className="w-6 h-6 text-indigo-600" />
              Comunhão de Bens
            </h3>
            <p className="text-gray-400 text-[10px] font-black uppercase tracking-widest mt-1">
              {currentMissionId === 'all' ? 'Consolidado por Missão' : `Detalhamento: ${missions.find(m => m.id === currentMissionId)?.name}`}
            </p>
          </div>

          {/* Summary Row for Obra and CV/Cal */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 relative z-10 w-full lg:w-auto">
            <div className="bg-indigo-50/50 p-6 rounded-3xl border border-indigo-100 flex items-center justify-between gap-8">
              <div>
                <p className="text-[10px] font-black text-indigo-400 uppercase tracking-widest mb-1">Comunhão da Obra</p>
                <div className="flex items-baseline gap-2">
                  <h4 className="text-2xl font-black text-indigo-600">{communionStatsGO.percentage}%</h4>
                  <span className="text-[10px] text-indigo-400 font-bold uppercase tracking-widest">Fidelidade</span>
                </div>
                <p className="text-[10px] text-indigo-400 font-bold mt-1">{communionStatsGO.count} de {communionStatsGO.total} ativos</p>
              </div>
              <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-indigo-600 shadow-sm shrink-0">
                <Users size={24} />
              </div>
            </div>
            <div className="bg-pink-50/50 p-6 rounded-3xl border border-pink-100 flex items-center justify-between gap-8">
              <div>
                <p className="text-[10px] font-black text-pink-400 uppercase tracking-widest mb-1">Comunhão CV / Cal</p>
                <div className="flex items-baseline gap-2">
                  <h4 className="text-2xl font-black text-pink-600">{communionStatsCelula.percentage}%</h4>
                  <span className="text-[10px] text-pink-400 font-bold uppercase tracking-widest">Fidelidade</span>
                </div>
                <p className="text-[10px] text-pink-400 font-bold mt-1">{communionStatsCelula.count} de {communionStatsCelula.total} ativos</p>
              </div>
              <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-pink-600 shadow-sm shrink-0">
                <Award size={24} />
              </div>
            </div>
          </div>
          
          <div className="flex bg-gray-50 p-1.5 rounded-2xl border border-gray-100">
            <button 
              onClick={() => setCommunionType('grupo')}
              className={`px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                communionType === 'grupo' 
                  ? 'bg-white text-indigo-600 shadow-sm border border-gray-100' 
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              Obra
            </button>
            <button 
              onClick={() => setCommunionType('celula')}
              className={`px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                communionType === 'celula' 
                  ? 'bg-white text-pink-600 shadow-sm border border-gray-100' 
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              CV / Cal
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 relative z-10">
          {detailedBreakdown.map((item, idx) => (
            <motion.div 
              key={item.id}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.05 }}
              className="p-8 rounded-[2.5rem] bg-gray-50/50 border border-gray-100 hover:bg-white hover:shadow-xl transition-all group/item"
            >
              <div className="flex justify-between items-start mb-6">
                <div>
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">
                    {currentMissionId === 'all' ? 'Missão' : (communionType === 'grupo' ? 'Obra' : 'CV / Cal')}
                  </p>
                  <h4 className="text-xl font-black text-gray-900 leading-tight">{item.name}</h4>
                </div>
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center border border-gray-100 shadow-sm group-hover/item:scale-110 transition-transform ${
                  communionType === 'grupo' ? 'bg-indigo-50 text-indigo-600' : 'bg-pink-50 text-pink-600'
                }`}>
                  {currentMissionId === 'all' ? <MapPin size={20} /> : (communionType === 'grupo' ? <Users size={20} /> : <Award size={20} />)}
                </div>
              </div>
              
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between items-end mb-2">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Fidelidade</p>
                    <p className={`text-xl font-black ${communionType === 'grupo' ? 'text-indigo-600' : 'text-pink-600'}`}>
                      {item.percentage.toFixed(1)}%
                    </p>
                  </div>
                  <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
                    <motion.div 
                      initial={{ width: 0 }}
                      whileInView={{ width: `${item.percentage}%` }}
                      className={`h-full ${communionType === 'grupo' ? 'bg-indigo-600' : 'bg-pink-600'}`}
                    />
                  </div>
                </div>
                <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">
                  {item.contributors} de {item.total} membros ativos
                </p>
              </div>
            </motion.div>
          ))}
          
          {detailedBreakdown.length === 0 && (
            <div className="col-span-full py-12 text-center">
              <p className="text-gray-400 font-medium">Nenhum registro encontrado para este filtro.</p>
            </div>
          )}
        </div>
      </div>

      {/* 4. New Members Section */}
      <div className="bg-white p-10 rounded-[3.5rem] shadow-sm border border-gray-100 relative overflow-hidden group mt-8">
        <div className="absolute top-0 right-0 w-64 h-64 -mr-32 -mt-32 bg-indigo-600/5 rounded-full blur-3xl" />
        <div className="flex items-center justify-between mb-10 relative z-10">
          <div>
            <h3 className="text-2xl font-black text-gray-900">Membros Recém-Chegados</h3>
            <p className="text-gray-400 text-[10px] font-black uppercase tracking-widest mt-1">Bem-vindos à comunidade</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 relative z-10">
          {filteredMembers
            .sort((a, b) => (safeToDate(b.joinedAt)?.getTime() || 0) - (safeToDate(a.joinedAt)?.getTime() || 0))
            .slice(0, 4)
            .map((m, idx) => (
              <motion.div 
                key={m.id} 
                initial={{ opacity: 0, x: -20 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ delay: idx * 0.1 }}
                className="flex items-center gap-5 p-6 rounded-[2rem] bg-gray-50/50 border border-gray-100 hover:bg-white hover:shadow-xl hover:-translate-y-1 transition-all group/item"
              >
                <div className="w-16 h-16 bg-white rounded-[1.25rem] shadow-sm flex items-center justify-center text-indigo-600 font-black text-2xl border border-gray-50 group-hover/item:scale-110 transition-transform">
                  {m.name.charAt(0)}
                </div>
                <div>
                  <p className="font-black text-gray-900 text-lg leading-tight">{m.name}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <Calendar className="w-3 h-3 text-gray-400" />
                    <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">Entrou em {m.joinedAt ? format(safeToDate(m.joinedAt)!, 'dd/MM/yyyy') : 'N/A'}</p>
                  </div>
                </div>
              </motion.div>
            ))}
        </div>
      </div>

      {isAdmin && missions.length === 0 && (
        <div className="bg-indigo-50 p-16 rounded-[4rem] border-2 border-dashed border-indigo-200 text-center relative overflow-hidden mt-8">
          <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-indigo-600/5 to-transparent" />
          <div className="relative z-10">
            <div className="w-24 h-24 bg-white rounded-[2rem] shadow-2xl shadow-indigo-100 flex items-center justify-center mx-auto mb-8">
              <Database className="w-12 h-12 text-indigo-600" />
            </div>
            <h3 className="text-3xl font-black text-gray-900 mb-4 tracking-tight">Ambiente Vazio</h3>
            <p className="text-gray-500 mb-10 max-w-md mx-auto font-medium">Cadastre missões e grupos para começar a utilizar o Way of peace.</p>
          </div>
        </div>
      )}

      {/* Performance by Mission removed as requested */}
    </div>
  );
};

const CalendarView = ({ meetings, groups, missions, onAdd, onEdit, onDelete, onToggleAttendance, members, canEdit, isAdmin, userProfile }: { 
  meetings: Meeting[], 
  groups: Group[],
  missions: Mission[],
  onAdd: (defaultData?: any) => void, 
  onEdit: (m: Meeting) => void, 
  onDelete: (id: string) => void,
  onToggleAttendance: (meetingId: string, memberId: string) => void,
  members: Member[],
  canEdit: boolean,
  isAdmin: boolean,
  userProfile: UserProfile
}) => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(new Date());
  const [selectedMissionId, setSelectedMissionId] = useState<string>(
    isAdmin ? 'all' : (userProfile.missionId || 'all')
  );
  
  // Find all group/ministry IDs from affiliations
  const myAffiliations = userProfile.affiliations || [];
  const myGroupIds = myAffiliations.map(a => a.groupId).filter(Boolean) as string[];
  const myMinistryIds = myAffiliations.filter(a => groups.find(g => g.id === a.groupId)?.type === 'ministério').map(a => a.groupId) as string[];
  const myRegularGroupIds = myAffiliations.filter(a => groups.find(g => g.id === a.groupId)?.type !== 'ministério').map(a => a.groupId) as string[];

  const isSpecialRole = ['ministry_coordinator', 'nucleo'].includes(userProfile.role);
  const isMember = userProfile.role === 'member';

  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    (userProfile.role === 'admin' || userProfile.role === 'coordinator' || userProfile.role === 'regional_coordinator') ? 'all' : (userProfile.groupId || 'all')
  );
  const [viewType, setViewType] = useState<'group' | 'ministry'>(
    isSpecialRole ? 'ministry' : 'group'
  );

  const [selectedType, setSelectedType] = useState<string>('all');

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);

  const days = eachDayOfInterval({ start: startDate, end: endDate });

  const filteredMeetings = meetings.filter(m => {
    const missionMatch = selectedMissionId === 'all' || m.missionId === selectedMissionId;
    
    let groupMatch = false;
    if (selectedGroupId === 'all') {
      groupMatch = true;
    } else {
      // If they have both types of affiliations, they can toggle between group and ministry
      if (myMinistryIds.length > 0 && myRegularGroupIds.length > 0) {
        if (viewType === 'group') {
          groupMatch = myRegularGroupIds.includes(m.groupId);
        } else {
          groupMatch = myMinistryIds.includes(m.ministryId || m.groupId);
        }
      } else {
        groupMatch = m.groupId === selectedGroupId || m.ministryId === selectedGroupId;
      }
    }

    const typeMatch = selectedType === 'all' || m.type === selectedType;
    return missionMatch && (groupMatch || m.preacherId === userProfile.uid || ((!m.groupId || m.groupId === '') && m.type === 'assembleia')) && typeMatch;
  });

  const getMeetingForDay = (day: Date) => {
    return filteredMeetings.find(m => {
      const d = safeToDate(m.date);
      return d && isSameDay(d, day);
    });
  };

  const selectedMeeting = selectedDate ? getMeetingForDay(selectedDate) : null;

  const availableGroups = selectedMissionId === 'all' 
    ? (userProfile.role === 'regional_coordinator' 
        ? groups.filter(g => g.regional === userProfile.regional || missions.find(m => m.id === g.missionId)?.regional === userProfile.regional)
        : groups)
    : groups.filter(g => g.missionId === selectedMissionId);

  const canEditThisMeeting = (m: Meeting) => {
    if (isAdmin) return true;
    if (userProfile.role === 'coordinator' && m.missionId === userProfile.missionId) return true;
    
    if (viewType === 'ministry') {
      return (userProfile.role === 'ministry_coordinator' || userProfile.role === 'nucleo') && (m.groupId === userProfile.groupId || m.ministryId === userProfile.groupId);
    } else {
      return (userProfile.role === 'pastor' || userProfile.role === 'formador') && (m.groupId === userProfile.groupId || m.ministryId === userProfile.groupId);
    }
  };

  const canAddEvent = canEdit && selectedDate && !selectedMeeting && 
    selectedMissionId !== 'all' && 
    (isAdmin || userProfile.role === 'coordinator' || (
      (viewType === 'ministry' && (userProfile.role === 'ministry_coordinator' || userProfile.role === 'nucleo')) ||
      (viewType === 'group' && (userProfile.role === 'pastor' || userProfile.role === 'formador'))
    ));

  return (
    <div className="space-y-10 pb-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <header>
          <div className="flex items-center gap-4 mb-2">
            <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-200">
              <Calendar className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-4xl font-black text-gray-900 tracking-tighter">Calendário</h2>
          </div>
          <p className="text-gray-500 font-medium">Planeje e acompanhe os temas e formações do grupo.</p>
        </header>
        
        <div className="flex flex-wrap items-center gap-4">
          {isAdmin && (
            <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 group">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Missão</span>
              <select 
                className="text-sm font-black text-indigo-600 bg-transparent border-none focus:ring-0 cursor-pointer outline-none"
                value={selectedMissionId}
                onChange={(e) => {
                  setSelectedMissionId(e.target.value);
                  setSelectedGroupId('all');
                }}
              >
                <option value="all">Todas</option>
                {missions.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          )}

          {myMinistryIds.length > 0 && myRegularGroupIds.length > 0 && (
            <div className="flex bg-gray-100 p-1 rounded-xl">
              <button
                onClick={() => setViewType('group')}
                className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${viewType === 'group' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}
              >
                Grupo
              </button>
              <button
                onClick={() => setViewType('ministry')}
                className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${viewType === 'ministry' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}
              >
                Ministério
              </button>
            </div>
          )}
          {(isAdmin || userProfile.role === 'coordinator') && (
            <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 group">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Grupo</span>
              <select 
                className="text-sm font-black text-indigo-600 bg-transparent border-none focus:ring-0 cursor-pointer outline-none"
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
              >
                <option value="all">Todos os Grupos</option>
                {availableGroups.map(g => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </div>
          )}
          
          <div className="bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-1">
            <button 
              onClick={() => setCurrentDate(subMonths(currentDate, 1))}
              className="p-3 hover:bg-gray-50 rounded-xl transition-all text-gray-400 hover:text-indigo-600"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <span className="px-6 font-black text-gray-900 capitalize min-w-[160px] text-center text-lg tracking-tight">
              {format(currentDate, 'MMMM yyyy', { locale: ptBR })}
            </span>
            <button 
              onClick={() => setCurrentDate(addMonths(currentDate, 1))}
              className="p-3 hover:bg-gray-50 rounded-xl transition-all text-gray-400 hover:text-indigo-600"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-10">
        {/* Calendar Grid */}
        <div className="xl:col-span-8 bg-white rounded-[3.5rem] shadow-sm border border-gray-100 overflow-hidden flex flex-col">
          <div className="grid grid-cols-7 bg-gray-50/50 border-b border-gray-100">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(day => (
              <div key={day} className="py-6 text-center text-[10px] font-black text-gray-400 uppercase tracking-widest">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 flex-1">
            {days.map((day, idx) => {
              const meeting = getMeetingForDay(day);
              const isSelected = selectedDate && isSameDay(day, selectedDate);
              const isCurrentMonth = isSameMonth(day, monthStart);
              const isToday = isSameDay(day, new Date());

              return (
                <button
                  key={day.toISOString()}
                  onClick={() => setSelectedDate(day)}
                  className={`aspect-square p-2 sm:p-4 border-r border-b border-gray-50 flex flex-col items-center justify-start transition-all relative group ${
                    !isCurrentMonth ? 'bg-gray-50/30 text-gray-300' : 'text-gray-700 hover:bg-indigo-50/30'
                  } ${isSelected ? 'bg-indigo-50/50 ring-4 ring-inset ring-indigo-500/20 z-10' : ''}`}
                >
                  <span className={`text-sm font-black w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center rounded-2xl transition-all ${
                    isToday ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-200 scale-110' : 
                    isSelected ? 'bg-indigo-100 text-indigo-600' : ''
                  }`}>
                    {format(day, 'd')}
                  </span>
                  
                  {meeting && (
                    <motion.div 
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className="mt-auto w-full"
                    >
                      <div className={`w-2 h-2 rounded-full mx-auto mb-2 shadow-sm ${
                        meeting.type === 'formação' ? 'bg-blue-500' :
                        meeting.type === 'oração' ? 'bg-purple-500' :
                        meeting.type === 'assembleia' ? 'bg-amber-500' :
                        'bg-emerald-500'
                      }`} />
                      <div className="hidden md:block text-[9px] font-black text-indigo-600 truncate px-2 text-center uppercase tracking-tighter">
                        {meeting.theme}
                      </div>
                    </motion.div>
                  )}
                </button>
              );
            })}
          </div>
          
          {/* Legend */}
          <div className="flex flex-wrap gap-6 px-10 py-8 bg-gray-50/30 border-t border-gray-100">
            {[
              { type: 'formação', color: 'bg-blue-500', label: 'Formação' },
              { type: 'oração', color: 'bg-purple-500', label: 'Oração' },
              { type: 'assembleia', color: 'bg-amber-500', label: 'Assembleia' },
              { type: 'convivência/lazer', color: 'bg-emerald-500', label: 'Lazer' },
            ].map(item => (
              <button 
                key={item.type}
                onClick={() => setSelectedType(selectedType === item.type ? 'all' : item.type)}
                className={`flex items-center gap-3 px-4 py-2 rounded-xl transition-all border ${
                  selectedType === item.type 
                    ? 'bg-white border-indigo-200 shadow-sm ring-2 ring-indigo-500/5' 
                    : 'border-transparent hover:bg-white hover:shadow-sm'
                }`}
              >
                <div className={`w-2.5 h-2.5 rounded-full ${item.color} shadow-sm`} />
                <span className={`text-[10px] font-black uppercase tracking-widest ${selectedType === item.type ? 'text-indigo-600' : 'text-gray-400'}`}>
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Day Details */}
        <div className="xl:col-span-4 space-y-8">
          <motion.div 
            key={selectedDate?.toISOString()}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-white p-10 rounded-[3.5rem] shadow-sm border border-gray-100 min-h-[500px] flex flex-col relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 w-48 h-48 -mr-24 -mt-24 bg-indigo-600/5 rounded-full blur-3xl" />
            
            <div className="flex items-center justify-between mb-10 relative z-10">
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Agenda do Dia</p>
                <h3 className="text-2xl font-black text-gray-900 capitalize tracking-tight">
                  {selectedDate ? format(selectedDate, "EEEE, d 'de' MMMM", { locale: ptBR }) : 'Selecione um dia'}
                </h3>
              </div>
              
              <div className="flex gap-2">
                {canAddEvent && (
                  <button 
                    onClick={() => onAdd({ 
                      date: selectedDate!, 
                      type: selectedType !== 'all' ? selectedType : 'formação',
                      groupId: selectedGroupId !== 'all' ? selectedGroupId : '',
                      missionId: selectedMissionId !== 'all' ? selectedMissionId : ''
                    })}
                    className="w-12 h-12 bg-indigo-600 text-white rounded-2xl flex items-center justify-center hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100"
                  >
                    <Plus className="w-6 h-6" />
                  </button>
                )}
                {canEdit && selectedMeeting && canEditThisMeeting(selectedMeeting) && (
                  <>
                    <button 
                      onClick={() => onEdit(selectedMeeting)} 
                      className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center hover:bg-indigo-100 transition-all"
                    >
                      <Edit2 size={20} />
                    </button>
                    <button 
                      onClick={() => onDelete(selectedMeeting.id)} 
                      className="w-12 h-12 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center hover:bg-red-100 transition-all"
                    >
                      <Trash2 size={20} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {selectedMeeting ? (
              <div className="flex-1 flex flex-col relative z-10">
                <div className="flex flex-wrap gap-3 mb-8">
                  <span className={`text-[10px] font-black px-4 py-1.5 rounded-full uppercase tracking-widest border shadow-sm ${
                    selectedMeeting.type === 'formação' ? 'bg-blue-50 text-blue-600 border-blue-100' :
                    selectedMeeting.type === 'oração' ? 'bg-purple-50 text-purple-600 border-purple-100' :
                    selectedMeeting.type === 'assembleia' ? 'bg-amber-50 text-amber-600 border-amber-100' :
                    'bg-emerald-50 text-emerald-600 border-emerald-100'
                  }`}>
                    {selectedMeeting.type}
                  </span>
                  <div className="flex items-center gap-2 bg-indigo-50 text-indigo-600 text-[10px] font-black px-4 py-1.5 rounded-full uppercase tracking-widest border border-indigo-100 shadow-sm">
                    <Users className="w-3 h-3" />
                    {selectedMeeting.preacher || 'A definir'}
                  </div>
                </div>
                  
                <h4 className="text-3xl font-black text-gray-900 mb-6 leading-tight tracking-tighter">{selectedMeeting.theme}</h4>
                
                <div 
                  className="text-gray-600 text-sm mb-10 prose prose-indigo max-w-none flex-1 leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: selectedMeeting.description || 'Sem descrição disponível para este encontro.' }}
                />

                <div className="space-y-6 pt-8 border-t border-gray-50">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center">
                        <Users className="w-5 h-5 text-indigo-600" />
                      </div>
                      <div>
                        <p className="text-lg font-black text-gray-900">{(selectedMeeting.attendance || []).length}</p>
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Presentes</p>
                      </div>
                    </div>
                  </div>

                  {canEdit && canEditThisMeeting(selectedMeeting) && (
                    <div className="flex flex-wrap gap-2">
                      {members.filter(m => {
                        if (m.status === 'desligado') return false;
                        // If it's an assembleia, show all members of the mission
                        if (selectedMeeting.type === 'assembleia') {
                          return m.missionId === selectedMeeting.missionId;
                        }
                        // Otherwise, filter by groupId or ministryId
                        return m.groupId === selectedMeeting.groupId || (selectedMeeting.ministryId && m.ministryId === selectedMeeting.ministryId);
                      }).map(member => {
                        const isPresent = (selectedMeeting.attendance || []).includes(member.id);
                        return (
                          <button
                            key={member.id}
                            onClick={() => onToggleAttendance(selectedMeeting.id, member.id)}
                            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border ${
                              isPresent
                                ? 'bg-green-50 text-green-700 border-green-200 shadow-sm'
                                : 'bg-gray-50 text-gray-400 border-gray-100 hover:bg-gray-100'
                            }`}
                          >
                            {member.name.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-10 bg-gray-50/50 rounded-[2.5rem] border-2 border-dashed border-gray-200 relative z-10">
                <div className="w-20 h-20 bg-white rounded-3xl shadow-xl shadow-gray-100 flex items-center justify-center mb-6">
                  <Calendar className="w-10 h-10 text-gray-200" />
                </div>
                <h4 className="text-xl font-black text-gray-900 mb-2">Dia Livre</h4>
                <p className="text-gray-400 text-sm font-medium max-w-[200px]">Nenhum encontro agendado para este dia.</p>
                {canAddEvent && (
                  <button 
                    onClick={() => onAdd({ 
                      date: selectedDate || new Date(),
                      groupId: selectedGroupId !== 'all' ? selectedGroupId : '',
                      missionId: selectedMissionId !== 'all' ? selectedMissionId : ''
                    })}
                    className="mt-8 bg-white text-indigo-600 px-8 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest border border-indigo-100 shadow-sm hover:bg-indigo-50 transition-all"
                  >
                    Agendar Agora
                  </button>
                )}
              </div>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
};

const MembersView = ({ members, groups, missions, meetings, onAdd, onEdit, onDelete, canEdit, isAdmin, handleExportExcel, userProfile }: { 
  members: Member[], 
  groups: Group[],
  missions: Mission[],
  meetings: Meeting[],
  onAdd: () => void,
  onEdit: (m: Member) => void,
  onDelete: (id: string) => void,
  canEdit: boolean,
  isAdmin: boolean,
  handleExportExcel: () => void,
  userProfile: UserProfile
}) => {
  const [selectedMissionId, setSelectedMissionId] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const filteredMembers = members.filter(m => {
    const missionMatch = selectedMissionId === 'all' || m.missionId === selectedMissionId;
    const nameMatch = m.name.toLowerCase().includes(searchTerm.toLowerCase());
    return missionMatch && nameMatch;
  });

  const getMemberStatus = (member: Member) => {
    if (member.status === 'desligado') return 'desligado';
    
    const memberMeetings = meetings.filter(m => 
      (member.groupId && m.groupId === member.groupId) || 
      (member.ministryId && (m.groupId === member.ministryId || m.ministryId === member.ministryId))
    );
    if (memberMeetings.length === 0) return member.status || 'evadido';

    const attendedCount = memberMeetings.filter(m => 
      Array.isArray(m.attendance) && m.attendance.includes(member.id)
    ).length;

    const percentage = (attendedCount / memberMeetings.length) * 100;

    if (percentage > 50) return 'frequente';
    if (percentage >= 20) return 'flutuante';
    return 'evadido';
  };

  return (
    <div className="space-y-10 pb-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <header>
          <div className="flex items-center gap-4 mb-2">
            <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-200">
              <Users className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-4xl font-black text-gray-900 tracking-tighter">Membros</h2>
          </div>
          <p className="text-gray-500 font-medium">Gestão e acompanhamento do rebanho da comunidade.</p>
        </header>
        
        <div className="flex flex-wrap items-center gap-4">
          <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 w-full sm:w-64">
            <Search className="w-4 h-4 text-gray-400" />
            <input 
              type="text"
              placeholder="Buscar membro..."
              className="text-sm font-medium text-gray-900 bg-transparent border-none focus:ring-0 outline-none w-full"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {(isAdmin || userProfile.role === 'regional_coordinator') && (
            <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 group">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Filtrar Missão</span>
              <select 
                className="text-sm font-black text-indigo-600 bg-transparent border-none focus:ring-0 cursor-pointer outline-none"
                value={selectedMissionId}
                onChange={(e) => setSelectedMissionId(e.target.value)}
              >
                <option value="all">Todas as Missões</option>
                {missions.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          )}
          
          {canEdit && (
            <div className="flex items-center gap-3">
              <button 
                onClick={handleExportExcel}
                className="w-12 h-12 bg-white text-emerald-600 border border-gray-100 rounded-2xl flex items-center justify-center hover:bg-emerald-50 transition-all shadow-sm group"
                title="Exportar Excel"
              >
                <Download className="w-5 h-5 group-hover:scale-110 transition-transform" />
              </button>
              <button 
                onClick={onAdd}
                className="bg-indigo-600 text-white px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-3 hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100 group"
              >
                <Plus className="w-5 h-5 group-hover:rotate-90 transition-transform" />
                Novo Membro
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-[3.5rem] shadow-sm border border-gray-100 overflow-hidden relative group">
        <div className="absolute top-0 right-0 w-64 h-64 -mr-32 -mt-32 bg-indigo-600/5 rounded-full blur-3xl" />
        <DraggableScrollContainer className="relative z-10">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50/50 border-b border-gray-100 font-mono">
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Membro</th>
                {(isAdmin || userProfile.role === 'regional_coordinator') && <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Missão</th>}
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Grupo / Célula</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Ministério</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Tipo</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Nível</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Status</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] whitespace-nowrap">Nascimento</th>
                {canEdit && <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] text-center whitespace-nowrap">Ações</th>}
              </tr>
            </thead>
          <tbody className="divide-y divide-gray-50">
              {filteredMembers.map((m, idx) => {
                const dynamicStatus = getMemberStatus(m);
                const isCommunity = isCommunityMember(m.type);
                return (
                  <motion.tr 
                    key={m.id} 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.05 }}
                    className="hover:bg-indigo-50/20 transition-colors group/row"
                  >
                    <td className="px-10 py-8">
                      <div className="flex items-center gap-5">
                        <div className="w-14 h-14 bg-white text-indigo-600 rounded-2xl flex items-center justify-center font-black text-xl shadow-sm border border-gray-50 group-hover/row:scale-110 group-hover/row:rotate-3 transition-all overflow-hidden bg-gray-50">
                          {m.photoURL ? (
                            <img src={m.photoURL} alt={m.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                          ) : (
                            m.name.charAt(0)
                          )}
                        </div>
                        <div>
                          <p className="font-black text-gray-900 text-lg leading-tight tracking-tight">{m.name}</p>
                          <div className="flex items-center gap-3 mt-2">
                            <span className="text-[9px] font-black text-gray-400 uppercase tracking-widest bg-gray-50 px-2 py-0.5 rounded-md border border-gray-100">{m.role || 'Membro'}</span>
                            <div className="flex items-center gap-3">
                              {m.phone && (
                                <a 
                                  href={`https://wa.me/${m.phone.replace(/\D/g, '')}`} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="text-emerald-500 hover:scale-125 transition-transform"
                                  title={m.phone}
                                >
                                  <Phone size={14} />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </td>
                    {(isAdmin || userProfile.role === 'regional_coordinator') && (
                      <td className="px-10 py-8">
                        <p className="text-[10px] font-black text-indigo-600 uppercase tracking-widest bg-indigo-50 px-3 py-1 rounded-full w-fit border border-indigo-100">
                          {missions.find(miss => miss.id === m.missionId)?.name || '-'}
                        </p>
                      </td>
                    )}
                    <td className="px-10 py-8">
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${m.type === 'obra' ? 'bg-indigo-400' : (isCommunityMember(m.type) ? 'bg-amber-400' : 'bg-emerald-400')}`} />
                        <p className="text-sm font-black text-gray-700 tracking-tight">
                          {groups.find(g => g.id === m.groupId)?.name || '-'}
                        </p>
                      </div>
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mt-1 ml-4">
                        {m.type === 'obra' ? 'Grupo de Oração' : 'Célula'}
                      </p>
                    </td>
                    <td className="px-10 py-8">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-purple-400" />
                        <p className="text-sm font-black text-gray-700 tracking-tight">
                          {groups.find(g => g.id === m.ministryId)?.name || '-'}
                        </p>
                      </div>
                    </td>
                    <td className="px-10 py-8">
                      <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                        {isCommunityMember(m.type) ? m.type : 'Obra'}
                      </span>
                    </td>
                    <td className="px-10 py-8">
                      {m.formativeLevel ? (
                        <span className="px-3 py-1 bg-purple-50 text-purple-600 rounded-lg text-[10px] font-black uppercase tracking-widest border border-purple-100">
                          {m.formativeLevel}
                        </span>
                      ) : (
                        <span className="text-gray-300 text-[10px] font-black uppercase tracking-widest">-</span>
                      )}
                    </td>
                    <td className="px-10 py-8">
                      <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full w-fit border ${
                        dynamicStatus === 'frequente' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' :
                        dynamicStatus === 'flutuante' ? 'bg-amber-50 text-amber-600 border-amber-100' :
                        dynamicStatus === 'evadido' ? 'bg-orange-50 text-orange-600 border-orange-100' :
                        'bg-red-50 text-red-600 border-red-100'
                      }`}>
                        <div className={`w-1.5 h-1.5 rounded-full ${
                          dynamicStatus === 'frequente' ? 'bg-emerald-500' :
                          dynamicStatus === 'flutuante' ? 'bg-amber-500' :
                          dynamicStatus === 'evadido' ? 'bg-orange-500' :
                          'bg-red-500'
                        }`} />
                        <span className="text-[10px] font-black uppercase tracking-widest">
                          {dynamicStatus === 'frequente' ? 'Frequente' : 
                           dynamicStatus === 'flutuante' ? 'Flutuante' : 
                           dynamicStatus === 'evadido' ? 'Evadido' : 'Desligado'}
                        </span>
                      </div>
                    </td>


                    <td className="px-10 py-8">
                      <p className="text-sm font-black text-gray-500 tabular-nums">
                        {(() => {
                          const d = safeToDate(m.birthDate);
                          return d ? format(d, 'dd/MM/yyyy') : 'N/A';
                        })()}
                      </p>
                    </td>
                    {canEdit && (
                      <td className="px-10 py-8">
                        <div className="flex items-center justify-center gap-2">
                          <button 
                            onClick={() => onEdit(m)} 
                            className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center hover:bg-indigo-100 transition-all"
                            title="Editar"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button 
                            onClick={() => onDelete(m.id)} 
                            className="w-10 h-10 bg-red-50 text-red-600 rounded-xl flex items-center justify-center hover:bg-red-100 transition-all"
                            title="Excluir"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    )}
                  </motion.tr>
                );
              })}
            </tbody>
          </table>
        </DraggableScrollContainer>
      </div>
    </div>
  );
};

const CommunionView = ({ communions, members, missions, groups, onAdd, onEdit, onDelete, canEdit, isAdmin, userProfile }: { 
  communions: Communion[], 
  members: Member[], 
  missions: Mission[],
  groups: Group[],
  onAdd: (missionId: string, groupId?: string) => void,
  onEdit: (c: Communion) => void,
  onDelete: (id: string) => void,
  canEdit: boolean,
  isAdmin: boolean,
  userProfile: UserProfile
}) => {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedMissionId, setSelectedMissionId] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<GroupStatusFilter>('ativos');
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [partFilter, setPartFilter] = useState<PartFilter>('todos');

  // Células e grupos de oração lidos ao vivo do Benfeitor da Paz para o mês escolhido (situação, membros e quem partilhou)
  const [bf, setBf] = useState<BfOverview | null>(null);
  const [bfState, setBfState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [bfMsg, setBfMsg] = useState('');
  useEffect(() => {
    let alive = true;
    setBfState('loading');
    fetchBenfeitorOverview(selectedMonth).then(r => {
      if (!alive) return;
      if (r.ok) { setBf(r.data); setBfState('ok'); }
      else { setBf(null); setBfState('error'); setBfMsg(r.message); }
    });
    return () => { alive = false; };
  }, [selectedMonth]);
  const bfByGroup = new Map<string, BfOverviewGroup>();
  if (bf && bf.month === selectedMonth) for (const g of bf.groups) if (g.id) bfByGroup.set(g.id, g);
  // situação ao vivo (Benfeitor) quando disponível; senão a gravada no Wop
  const liveGroup = (g: Group): Group => {
    const b = bfByGroup.get(g.id);
    return b ? { ...g, isActive: b.active } : g;
  };
  
  const getMemberName = (id: string) => members.find(m => m.id === id)?.name || 'Membro desconhecido';

  const filteredGroups = groups
    .filter(g => {
      const missionMatch = selectedMissionId === 'all' || g.missionId === selectedMissionId;
      const regionalMatch = userProfile.role !== 'regional_coordinator' || g.regional === userProfile.regional || missions.find(m => m.id === g.missionId)?.regional === userProfile.regional;
      const nameMatch = g.name.toLowerCase().includes(searchTerm.toLowerCase());
      return missionMatch && regionalMatch && nameMatch && matchesGroupStatus(liveGroup(g), statusFilter);
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const activeStatuses: MemberStatus[] = ['frequente', 'flutuante', 'evadido'];

  const getGroupStats = (groupId: string, monthStr: string) => {
    // monthStr is yyyy-MM
    const bfg = bf && bf.month === monthStr ? bfByGroup.get(groupId) : undefined;
    if (bfg) {
      return { uniqueContributors: bfg.fez, totalMembers: bfg.total, percentage: bfg.total > 0 ? (bfg.fez / bfg.total) * 100 : 0 };
    }
    const groupMembers = members.filter(m => (m.groupId === groupId || m.ministryId === groupId) && activeStatuses.includes(m.status));
    const groupCommunions = communions.filter(c => {
      if (c.groupId !== groupId && c.ministryId !== groupId) return false;
      const cMonth = c.month || (safeToDate(c.date) ? format(safeToDate(c.date)!, 'yyyy-MM') : null);
      return cMonth === monthStr;
    });
    const uniqueContributors = new Set(groupCommunions.map(c => c.memberId)).size;
    const totalMembers = groupMembers.length;
    const percentage = totalMembers > 0 ? (uniqueContributors / totalMembers) * 100 : 0;
    return { uniqueContributors, totalMembers, percentage };
  };

  const getMissionStats = (missionId: string, monthStr: string) => {
    // Com o Benfeitor: soma das células/grupos de oração da missão que passam no filtro de situação
    if (bf && bf.month === monthStr) {
      let total = 0, fez = 0, any = false;
      for (const g of groups) {
        if (g.missionId !== missionId || !matchesGroupStatus(liveGroup(g), statusFilter)) continue;
        const b = bfByGroup.get(g.id);
        if (!b) continue;
        any = true; total += b.total; fez += b.fez;
      }
      if (any) return { uniqueContributors: fez, totalMembers: total, percentage: total > 0 ? (fez / total) * 100 : 0 };
    }
    const missionMembers = members.filter(m => m.missionId === missionId && activeStatuses.includes(m.status));
    const missionCommunions = communions.filter(c => {
      let mId = c.missionId;
      if (!mId) {
        const group = groups.find(g => g.id === c.groupId || g.id === c.ministryId);
        mId = group?.missionId;
      }
      if (!mId) {
        const member = members.find(m => m.id === c.memberId);
        mId = member?.missionId;
      }
      if (mId !== missionId) return false;
      const cMonth = c.month || format(safeToDate(c.date)!, 'yyyy-MM');
      return cMonth === monthStr;
    });
    const uniqueContributors = new Set(missionCommunions.map(c => c.memberId)).size;
    const totalMembers = missionMembers.length;
    const percentage = totalMembers > 0 ? (uniqueContributors / totalMembers) * 100 : 0;
    return { uniqueContributors, totalMembers, percentage };
  };

  const getStatsForYear = (groupId: string, year: number) => {
    const group = groups.find(g => g.id === groupId);
    const createdAt = group?.createdAt ? safeToDate(group.createdAt) : new Date(year, 0, 1);
    const createdYear = createdAt?.getFullYear() || year;
    const createdMonth = (createdAt?.getMonth() || 0) + 1;

    // Determine range of months to consider for this year
    const currentYear = new Date().getFullYear();
    const currentMonthNum = new Date().getMonth() + 1;
    
    let startMonth = 1;
    let endMonth = 12;

    if (year < createdYear) return { avgPercentage: 0, totalContributions: 0 };
    if (year === createdYear) startMonth = createdMonth;
    if (year === currentYear) endMonth = currentMonthNum;

    let totalMonthlyPercentages = 0;
    let monthsCount = 0;

    for (let m = startMonth; m <= endMonth; m++) {
        const mStr = m.toString().padStart(2, '0');
        totalMonthlyPercentages += getGroupStats(groupId, `${year}-${mStr}`).percentage;
        monthsCount++;
    }

    const avgPercentage = monthsCount > 0 ? totalMonthlyPercentages / monthsCount : 0;
    
    const groupCommunions = communions.filter(c => {
      if (c.groupId !== groupId && c.ministryId !== groupId) return false;
      const cMonth = c.month || (safeToDate(c.date) ? format(safeToDate(c.date)!, 'yyyy-MM') : null);
      return cMonth?.startsWith(`${year}-`);
    });
    
    return { avgPercentage, totalContributions: groupCommunions.length };
  };

  if (selectedMemberId) {
    const mem = members.find(m => m.id === selectedMemberId);
    const memGroup = mem ? groups.find(g => g.id === mem.groupId) : undefined;
    const records = communions
      .filter(c => c.memberId === selectedMemberId)
      .map(c => {
        const d = safeToDate(c.date);
        const month = c.month || (d ? format(d, 'yyyy-MM') : '');
        const dateLabel = c.month ? `${c.month.split('-')[1]}/${c.month.split('-')[0]}` : (d ? format(d, 'dd/MM/yyyy') : '');
        return { id: c.id, month, dateLabel, description: c.description };
      })
      .filter(r => r.month);
    return (
      <MemberCommunionHistory
        memberId={selectedMemberId}
        memberName={mem?.name || getMemberName(selectedMemberId)}
        subtitle={memGroup?.name}
        levelLabel={mem?.formativeLevel || null}
        localRecords={records}
        canEdit={canEdit}
        onBack={() => setSelectedMemberId(null)}
        onEdit={(id) => { const c = communions.find(x => x.id === id); if (c) onEdit(c); }}
        onDelete={onDelete}
      />
    );
  }

  if (selectedGroupId) {
    const group = groups.find(g => g.id === selectedGroupId);
    const groupCommunions = communions.filter(c => {
      return c.groupId === selectedGroupId || c.ministryId === selectedGroupId;
    });

    const currentYear = new Date().getFullYear();
    const ytdStats = getStatsForYear(selectedGroupId, currentYear);

    const historyMonths = Array.from(new Set(groupCommunions.map(c => {
      return c.month || (safeToDate(c.date) ? format(safeToDate(c.date)!, 'yyyy-MM') : null);
    }))).filter(Boolean) as string[];
    
    historyMonths.sort((a, b) => b.localeCompare(a));

    const groupMemberList = members
      .filter(m => (m.groupId === selectedGroupId || m.ministryId === selectedGroupId) && m.status !== 'desligado')
      .sort((a, b) => a.name.localeCompare(b.name));
    const bfGroup = bfByGroup.get(selectedGroupId);

    return (
      <div className="space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-6">
            <button 
              onClick={() => setSelectedGroupId(null)}
              className="w-12 h-12 bg-white border border-gray-100 rounded-2xl flex items-center justify-center text-gray-600 hover:bg-gray-50 transition-all shadow-sm"
            >
              <ArrowLeft className="w-6 h-6" />
            </button>
            <header>
              <h2 className="text-3xl font-black text-gray-900 tracking-tighter">{group?.name}</h2>
              <p className="text-gray-500 font-medium">Histórico de Comunhão de Bens</p>
            </header>
          </div>
          {canEdit && (
            <button 
              onClick={() => onAdd(group?.missionId || 'all', group?.id)}
              className="bg-indigo-600 text-white px-8 py-4 rounded-[2rem] font-black text-xs uppercase tracking-widest flex items-center gap-2 hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100"
            >
              <Plus className="w-5 h-5" />
              Nova Partilha
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-gradient-to-br from-indigo-600 to-indigo-800 p-8 rounded-[3rem] text-white shadow-2xl shadow-indigo-200 relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 w-32 h-32 -mr-8 -mt-8 bg-white/10 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700" />
            <p className="text-[10px] font-black opacity-80 uppercase tracking-widest mb-4">Ano {currentYear} (YTD)</p>
            <div className="flex items-end justify-between relative z-10">
              <div>
                <p className="text-4xl font-black mb-1">{ytdStats.avgPercentage.toFixed(1)}%</p>
                <p className="text-[10px] opacity-80 font-black uppercase tracking-widest">Média Mensal • {ytdStats.totalContributions} partilhas</p>
              </div>
              <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center backdrop-blur-sm">
                <TrendingUp className="w-6 h-6" />
              </div>
            </div>
            <div className="mt-8 h-2 bg-white/20 rounded-full overflow-hidden relative z-10">
              <motion.div 
                initial={{ width: 0 }}
                animate={{ width: `${ytdStats.avgPercentage}%` }}
                transition={{ duration: 1, ease: "easeOut" }}
                className="h-full bg-white"
              />
            </div>
          </motion.div>

          {historyMonths.map((month, idx) => {
            const { percentage, uniqueContributors, totalMembers } = getGroupStats(selectedGroupId, month);
            const [y, m] = month.split('-');
            const displayMonth = `${m}/${y}`;
            return (
              <motion.div 
                key={month} 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                className="bg-white p-8 rounded-[3rem] border border-gray-100 shadow-sm hover:shadow-xl transition-all group"
              >
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-4">{displayMonth}</p>
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-3xl font-black text-indigo-600 mb-1">{percentage.toFixed(1)}%</p>
                    <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">{uniqueContributors} de {totalMembers} membros</p>
                  </div>
                  <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
                    <Heart className="w-6 h-6" />
                  </div>
                </div>
                <div className="mt-8 h-2 bg-gray-50 rounded-full overflow-hidden">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${percentage}%` }}
                    transition={{ duration: 1, ease: "easeOut", delay: idx * 0.05 }}
                    className={`h-full ${percentage >= 80 ? 'bg-green-500' : percentage >= 50 ? 'bg-indigo-500' : 'bg-orange-500'}`}
                  />
                </div>
              </motion.div>
            );
          })}
        </div>

        <div className="space-y-6">
          <div>
            <h3 className="text-2xl font-black text-gray-900 tracking-tight">Membros</h3>
            {!bfGroup && <p className="text-xs font-bold text-gray-400 mt-1">Toque no nome para ver o histórico de comunhão de bens.</p>}
          </div>
          {bfGroup && (
            <BfGroupMembers group={bfGroup} month={selectedMonth} filter={partFilter} onFilter={setPartFilter} onOpenMember={setSelectedMemberId} />
          )}
          {!bfGroup && <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {groupMemberList.map(m => (
              <button
                key={m.id}
                onClick={() => setSelectedMemberId(m.id)}
                className="bg-white p-5 rounded-[2rem] shadow-sm border border-gray-100 flex items-center justify-between gap-3 text-left hover:shadow-lg hover:border-indigo-100 transition-all"
              >
                <span className="font-black text-gray-900 leading-tight">{m.name}</span>
                {m.formativeLevel && (
                  <span className="px-3 py-1 bg-purple-50 text-purple-600 rounded-lg text-[10px] font-black uppercase tracking-widest border border-purple-100">{m.formativeLevel}</span>
                )}
              </button>
            ))}
            {groupMemberList.length === 0 && <p className="text-sm font-bold text-gray-400">Nenhum membro neste grupo.</p>}
          </div>}
        </div>

        <div className="space-y-6">
          <h3 className="text-2xl font-black text-gray-900 tracking-tight">Registros Individuais</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {groupCommunions.map((c, idx) => (
              <motion.div 
                key={c.id} 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: idx * 0.02 }}
                className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100 flex items-center justify-between group hover:shadow-lg transition-all"
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-indigo-50 text-indigo-600 group-hover:scale-110 transition-transform">
                    <Heart className="w-6 h-6" />
                  </div>
                  <div>
                    <button onClick={() => setSelectedMemberId(c.memberId)} className="font-black text-gray-900 leading-tight text-left hover:text-indigo-600 hover:underline transition-colors">{getMemberName(c.memberId)}</button>
                    <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mt-1">
                      {c.month ? `${c.month.split('-')[1]}/${c.month.split('-')[0]}` : format(safeToDate(c.date)!, 'dd/MM/yyyy')}
                    </p>
                    {c.description && <p className="text-xs text-gray-500 italic mt-2 line-clamp-1">{c.description}</p>}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button 
                      onClick={() => onEdit(c)} 
                      className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all"
                      title="Editar"
                    >
                      <Edit2 size={18} />
                    </button>
                    <button 
                      onClick={() => onDelete(c.id)} 
                      className="p-2 text-red-600 hover:bg-red-50 rounded-xl transition-all"
                      title="Excluir"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <header>
          <h2 className="text-3xl font-black text-gray-900 tracking-tighter">Comunhão de Bens</h2>
          <p className="text-gray-500 font-medium">Acompanhamento da fidelidade e partilha.</p>
        </header>
        <div className="flex flex-wrap items-center gap-4">
          <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 w-full sm:w-64">
            <Search className="w-4 h-4 text-gray-400" />
            <input 
              type="text"
              placeholder="Buscar grupo..."
              className="text-sm font-medium text-gray-900 bg-transparent border-none focus:ring-0 outline-none w-full"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-2xl border border-gray-100 shadow-sm">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Período</span>
            <input 
              type="month" 
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="text-xs font-black text-indigo-600 bg-transparent border-none focus:ring-0 cursor-pointer outline-none"
            />
          </div>
          <GroupStatusSelect value={statusFilter} onChange={setStatusFilter} />
          {(isAdmin || userProfile.role === 'regional_coordinator') && (
            <select 
              value={selectedMissionId}
              onChange={(e) => setSelectedMissionId(e.target.value)}
              className="px-6 py-3 bg-white border border-gray-100 rounded-2xl font-black text-xs text-indigo-600 focus:ring-4 focus:ring-indigo-500/10 outline-none shadow-sm transition-all uppercase tracking-widest"
            >
              <option value="all">Todas as Missões</option>
              {missions.filter(m => isAdmin || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional)).map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          )}
          {canEdit && (
            <button 
              onClick={() => onAdd(selectedMissionId)}
              className="w-12 h-12 bg-indigo-600 text-white rounded-2xl flex items-center justify-center hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100"
              title="Nova Partilha"
            >
              <Plus className="w-6 h-6" />
            </button>
          )}
        </div>
      </div>

      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
        {bfState === 'loading' && 'Atualizando do Benfeitor da Paz…'}
        {bfState === 'error' && `Benfeitor da Paz indisponível (${bfMsg}). Mostrando só as partilhas lançadas no Wop.`}
        {bfState === 'ok' && bf && (
          <>
            Dados do Benfeitor da Paz de {new Date(bf.generated_at).toLocaleString('pt-BR')}
            {bf.not_in_wop > 0 && ` • ${bf.not_in_wop} célula(s)/grupo(s) de oração do Benfeitor ainda não estão no Wop: use "Sincronizar agora" no card do Benfeitor`}
          </>
        )}
      </p>

      {/* Mission Previews */}
      {selectedMissionId === 'all' ? (
        <div className="space-y-6">
          <h3 className="text-xl font-black text-gray-900 tracking-tight flex items-center gap-2">
            <MapPin className="w-5 h-5 text-indigo-600" />
            Resumo por Missão
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {missions.map(m => {
              const stats = getMissionStats(m.id, selectedMonth);
              return (
                <motion.div 
                  key={m.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  onClick={() => setSelectedMissionId(m.id)}
                  className="bg-white p-6 rounded-[2.5rem] border border-gray-100 shadow-sm hover:shadow-lg transition-all cursor-pointer group"
                >
                  <div className="flex justify-between items-start mb-4">
                    <h4 className="font-black text-gray-900 text-lg leading-tight">{m.name}</h4>
                    <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center">
                      <TrendingUp size={18} />
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between items-end mb-1">
                        <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">Fidelidade</p>
                        <p className="text-lg font-black text-indigo-600">{stats.percentage.toFixed(1)}%</p>
                      </div>
                      <div className="h-1.5 bg-gray-50 rounded-full overflow-hidden">
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${stats.percentage}%` }}
                          className={`h-full ${stats.percentage >= 80 ? 'bg-green-500' : stats.percentage >= 50 ? 'bg-indigo-500' : 'bg-orange-500'}`}
                        />
                      </div>
                    </div>
                    <p className="text-[9px] text-gray-400 font-black uppercase tracking-widest">
                      {stats.uniqueContributors} de {stats.totalMembers} ativos
                    </p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {missions.filter(m => m.id === selectedMissionId).map(m => {
            const stats = getMissionStats(m.id, selectedMonth);
            return (
              <motion.div 
                key={m.id}
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-gradient-to-br from-indigo-600 to-indigo-800 p-8 rounded-[3rem] text-white shadow-xl shadow-indigo-100 flex flex-col md:flex-row md:items-center justify-between gap-8"
              >
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <MapPin className="w-5 h-5 opacity-80" />
                    <h3 className="text-2xl font-black tracking-tight">{m.name}</h3>
                  </div>
                  <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Resumo da Missão • {selectedMonth.split('-')[1]}/{selectedMonth.split('-')[0]}</p>
                </div>
                <div className="flex items-center gap-10">
                  <div className="text-center">
                    <p className="text-4xl font-black mb-1">{stats.percentage.toFixed(1)}%</p>
                    <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Fidelidade Total</p>
                  </div>
                  <div className="h-12 w-px bg-white/20 hidden md:block" />
                  <div className="text-center">
                    <p className="text-2xl font-black mb-1">{stats.uniqueContributors} / {stats.totalMembers}</p>
                    <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Participantes Ativos</p>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {filteredGroups.map((g, idx) => {
          const stats = getGroupStats(g.id, selectedMonth);
          return (
            <motion.div 
              key={g.id}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.05 }}
              onClick={() => setSelectedGroupId(g.id)}
              className="bg-white p-8 rounded-[3rem] border border-gray-100 shadow-sm hover:shadow-2xl hover:-translate-y-1 transition-all cursor-pointer group relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-48 h-48 -mr-16 -mt-16 bg-indigo-600/5 rounded-full blur-3xl group-hover:bg-indigo-600/10 transition-colors" />
              
              <div className="flex justify-between items-start mb-8 relative z-10">
                <div>
                  <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg mb-4 ${
                    g.type === 'celula' ? 'bg-pink-50 text-pink-600' : 
                    g.type === 'ministério' ? 'bg-purple-50 text-purple-600' : 
                    'bg-indigo-50 text-indigo-600'
                  }`}>
                    <div className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                      g.type === 'celula' ? 'bg-pink-500' : 
                      g.type === 'ministério' ? 'bg-purple-500' : 
                      'bg-indigo-500'
                    }`} />
                    <span className="text-[10px] font-black uppercase tracking-widest">
                      {g.type === 'celula' ? 'Célula' : g.type === 'ministério' ? 'Ministério' : 'Grupo de Oração'}
                    </span>
                  </div>
                  <h3 className="font-black text-gray-900 text-2xl leading-tight tracking-tight">{g.name}</h3>
                  {!isGroupActive(liveGroup(g)) && <div className="mt-2"><GroupInactiveBadge group={liveGroup(g)} /></div>}
                </div>
                <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
                  <PieChart className="w-6 h-6" />
                </div>
              </div>

              <div className="space-y-6 relative z-10">
                <div>
                  <div className="flex justify-between items-end mb-2">
                    <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">Fidelidade {selectedMonth.split('-')[1]}/{selectedMonth.split('-')[0]}</p>
                    <p className="text-xl font-black text-indigo-600">{stats.percentage.toFixed(0)}%</p>
                  </div>
                  <div className="h-2 bg-gray-50 rounded-full overflow-hidden">
                    <motion.div 
                      initial={{ width: 0 }}
                      whileInView={{ width: `${stats.percentage}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 1, ease: "easeOut" }}
                      className={`h-full ${stats.percentage >= 80 ? 'bg-green-500' : stats.percentage >= 50 ? 'bg-indigo-500' : 'bg-orange-500'}`}
                    />
                  </div>
                </div>
                
                <div className="flex items-center gap-4 pt-4 border-t border-gray-50">
                  <div className="w-10 h-10 bg-gray-50 rounded-xl flex items-center justify-center text-gray-400 border border-gray-100">
                    <Users size={18} />
                  </div>
                  <div>
                    <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mb-0.5">Participação</p>
                    <p className="text-sm font-bold text-gray-700">{stats.uniqueContributors} de {stats.totalMembers} membros</p>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};

const GroupDashboardView = ({ group, members, meetings, communions, users, onClose, onAddMember }: { 
  group: Group, 
  members: Member[], 
  meetings: Meeting[], 
  communions: Communion[],
  users: UserProfile[],
  onClose: () => void,
  onAddMember: (groupId: string) => void
}) => {
  const groupMembers = members.filter(m => m.groupId === group.id || m.ministryId === group.id);
  const groupMeetings = meetings.filter(m => m.groupId === group.id || m.ministryId === group.id);
  const groupCommunions = communions.filter(c => c.groupId === group.id || c.ministryId === group.id);
  const leader = users.find(u => u.uid === group.leaderId);

  const activeStatuses: MemberStatus[] = ['frequente', 'flutuante', 'evadido'];
  const activeMembers = groupMembers.filter(m => activeStatuses.includes(m.status)).length;

  const currentMonth = format(new Date(), 'yyyy-MM');
  const membersWithCommunionThisMonth = new Set(
    groupCommunions
      .filter(c => c.month === currentMonth || format(safeToDate(c.date)!, 'yyyy-MM') === currentMonth)
      .map(c => c.memberId)
  ).size;

  const communionPercentage = activeMembers > 0 
    ? ((membersWithCommunionThisMonth / activeMembers) * 100).toFixed(1) 
    : "0.0";

  const avgAttendance = groupMeetings.length > 0
    ? (groupMeetings.reduce((acc, m) => acc + (m.attendance?.length || 0), 0) / groupMeetings.length).toFixed(1)
    : "0.0";

  const attendancePercentage = activeMembers > 0 
    ? ((parseFloat(avgAttendance) / activeMembers) * 100).toFixed(1)
    : "0.0";

  return (
    <div className="space-y-8 pb-10">
      <div className="flex items-center gap-6">
        <button 
          onClick={onClose}
          className="w-12 h-12 bg-white border border-gray-100 rounded-2xl flex items-center justify-center text-gray-600 hover:bg-gray-50 transition-all shadow-sm"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <header>
          <div className="flex items-center gap-3 mb-1">
            <span className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest ${group.type === 'celula' ? 'bg-pink-50 text-pink-600' : (group.type === 'ministério' ? 'bg-purple-50 text-purple-600' : 'bg-indigo-50 text-indigo-600')}`}>
              {group.type === 'celula' ? 'Célula' : (group.type === 'ministério' ? 'Ministério' : 'Grupo de Oração')}
            </span>
            <span className="text-gray-400 text-xs font-bold">#{group.joinCode}</span>
          </div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tighter">{group.name}</h2>
        </header>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Responsável</p>
              <p className="font-black text-gray-900">{group.leaderRole || 'Líder'}</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            {leader?.photoURL ? (
              <img src={leader.photoURL} alt="" className="w-12 h-12 rounded-full object-cover border-2 border-indigo-100" referrerPolicy="no-referrer" />
            ) : (
              <div className="w-12 h-12 bg-gray-100 rounded-full flex items-center justify-center text-gray-400 font-bold">
                {leader?.displayName?.[0] || '?'}
              </div>
            )}
            <div>
              <p className="font-bold text-gray-900">{leader?.displayName || 'Não definido'}</p>
              <p className="text-xs text-gray-500">{leader?.email}</p>
            </div>
          </div>
        </div>

        <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center">
              <CheckCircle className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Frequência Média</p>
              <p className="font-black text-gray-900">{attendancePercentage}%</p>
            </div>
          </div>
          <div className="h-2 w-full bg-gray-50 rounded-full overflow-hidden">
            <div 
              className="h-full bg-emerald-500 transition-all duration-1000" 
              style={{ width: `${attendancePercentage}%` }}
            />
          </div>
          <p className="mt-3 text-[10px] font-black text-gray-400 uppercase tracking-widest">Média de {avgAttendance} membros em {groupMeetings.length} encontros</p>
        </div>

        <GroupCommunionCard
          groupId={group.id}
          fallback={{ percentage: communionPercentage, count: membersWithCommunionThisMonth, total: activeMembers }}
        />
      </div>

      <div className="bg-white rounded-[3rem] border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-8 border-b border-gray-50 flex items-center justify-between gap-4">
          <h3 className="text-xl font-black text-gray-900 tracking-tight">Lista de Membros ({groupMembers.length})</h3>
          <button 
            onClick={() => onAddMember(group.id)}
            className="flex items-center gap-2 px-6 py-2.5 bg-indigo-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100 group/btn"
          >
            <Plus size={16} className="group-hover:rotate-90 transition-transform" />
            Novo Membro
          </button>
        </div>
        <DraggableScrollContainer>
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50/50">
                <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Nome</th>
                <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Status</th>
                <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Vínculo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {groupMembers.map(m => (
                <tr key={m.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-8 py-4">
                    <p className="font-bold text-gray-900">{m.name}</p>
                    <p className="text-xs text-gray-500">{m.phone || 'Sem telefone'}</p>
                  </td>
                  <td className="px-8 py-4">
                    <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
                      m.status === 'frequente' ? 'bg-green-50 text-green-600' :
                      m.status === 'flutuante' ? 'bg-yellow-50 text-yellow-600' :
                      m.status === 'evadido' ? 'bg-orange-50 text-orange-600' :
                      'bg-red-50 text-red-600'
                    }`}>
                      {m.status === 'frequente' ? 'Frequente' : 
                       m.status === 'flutuante' ? 'Flutuante' : 
                       m.status === 'evadido' ? 'Evadido' : 'Desligado'}
                    </span>
                  </td>
                  <td className="px-8 py-4">
                    <span className="text-xs font-bold text-gray-600">{m.type}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DraggableScrollContainer>
      </div>
    </div>
  );
};

const GroupsView = ({ groups, missions, onAdd, onEdit, onDelete, onSelectGroup, isAdmin, userProfile, initialMissionFilter = 'all', onMissionFilterChange }: { 
  groups: Group[], 
  missions: Mission[],
  onAdd: () => void,
  onEdit: (g: Group) => void,
  onDelete: (id: string) => void,
  onSelectGroup: (g: Group) => void,
  isAdmin: boolean,
  userProfile: UserProfile,
  initialMissionFilter?: string,
  onMissionFilterChange?: (mid: string) => void
}) => {
  const [selectedMissionId, setSelectedMissionId] = useState<string>(initialMissionFilter);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<GroupStatusFilter>('ativos');

  useEffect(() => {
    setSelectedMissionId(initialMissionFilter);
  }, [initialMissionFilter]);

  const canAdd = isAdmin || userProfile.role === 'coordinator' || userProfile.role === 'regional_coordinator';

  const canEditGroup = (g: Group) => {
    if (isAdmin) return true;
    if (userProfile.role === 'regional_coordinator') {
      const mission = missions.find(m => m.id === g.missionId);
      return mission?.regional === userProfile.regional || g.regional === userProfile.regional;
    }
    if (userProfile.role === 'coordinator' && g.missionId === userProfile.missionId) return true;
    if (userProfile.role === 'ministry_coordinator' && g.id === userProfile.groupId) return true;
    if (userProfile.role === 'nucleo' && g.id === userProfile.groupId) return true;
    return g.leaderId === userProfile.uid;
  };

  const filteredGroups = groups
    .filter(g => {
      const missionMatch = selectedMissionId === 'all' || g.missionId === selectedMissionId;
      const regionalMatch = userProfile.role !== 'regional_coordinator' || g.regional === userProfile.regional || missions.find(m => m.id === g.missionId)?.regional === userProfile.regional;
      const nameMatch = g.name.toLowerCase().includes(searchTerm.toLowerCase());
      return missionMatch && regionalMatch && nameMatch && matchesGroupStatus(g, statusFilter);
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const handleMissionChange = (val: string) => {
    setSelectedMissionId(val);
    if (onMissionFilterChange) onMissionFilterChange(val);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <header>
          <h2 className="text-3xl font-black text-gray-900 tracking-tighter">Grupos, Células e Ministérios</h2>
          <p className="text-gray-500 font-medium">Gestão das comunidades, células e ministérios de evangelização.</p>
        </header>
        <div className="flex flex-wrap items-center gap-4">
          <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 w-full sm:w-64">
            <Search className="w-4 h-4 text-gray-400" />
            <input 
              type="text"
              placeholder="Buscar grupo..."
              className="text-sm font-medium text-gray-900 bg-transparent border-none focus:ring-0 outline-none w-full"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <GroupStatusSelect value={statusFilter} onChange={setStatusFilter} />
          {(isAdmin || userProfile.role === 'regional_coordinator') && (
            <select 
              value={selectedMissionId}
              onChange={(e) => handleMissionChange(e.target.value)}
              className="px-6 py-3 bg-white border border-gray-100 rounded-2xl font-black text-xs text-indigo-600 focus:ring-4 focus:ring-indigo-500/10 outline-none shadow-sm transition-all uppercase tracking-widest"
            >
              <option value="all">Todas as Missões</option>
              {missions.filter(m => isAdmin || (userProfile.role === 'regional_coordinator' && m.regional === userProfile.regional)).map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          )}
          {canAdd && (
            <button 
              onClick={onAdd} 
              className="w-12 h-12 bg-indigo-600 text-white rounded-2xl flex items-center justify-center hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100"
              title="Novo Grupo"
            >
              <Plus className="w-6 h-6" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {filteredGroups.map(g => (
          <motion.div 
            key={g.id}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            onClick={() => {
              const isMyGroup = g.id === userProfile.groupId || userProfile.affiliations?.some(a => a.groupId === g.id);
              const isMyRegional = userProfile.role === 'regional_coordinator' && missions.find(m => m.id === g.missionId)?.regional === userProfile.regional;
              if (isAdmin || userProfile.role === 'coordinator' || isMyRegional || isMyGroup) {
                onSelectGroup(g);
              }
            }}
            className={`bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 hover:shadow-2xl hover:-translate-y-1 transition-all relative overflow-hidden group cursor-pointer ${
              !(isAdmin || userProfile.role === 'coordinator' || (userProfile.role === 'regional_coordinator' && missions.find(m => m.id === g.missionId)?.regional === userProfile.regional) || (g.id === userProfile.groupId || userProfile.affiliations?.some(a => a.groupId === g.id))) ? 'opacity-50 grayscale' : ''
            }`}
          >
            <div className={`absolute top-0 right-0 w-48 h-48 -mr-16 -mt-16 rounded-full blur-3xl opacity-20 group-hover:opacity-30 transition-opacity ${g.type === 'celula' ? 'bg-pink-600' : (g.type === 'ministério' ? 'bg-purple-600' : 'bg-indigo-600')}`} />
            
            <div className="flex justify-between items-start mb-8 relative z-10">
              <div>
                <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg mb-4 ${g.type === 'celula' ? 'bg-pink-50 text-pink-600' : (g.type === 'ministério' ? 'bg-purple-50 text-purple-600' : 'bg-indigo-50 text-indigo-600')}`}>
                  <div className={`w-1.5 h-1.5 rounded-full animate-pulse ${g.type === 'celula' ? 'bg-pink-500' : (g.type === 'ministério' ? 'bg-purple-500' : 'bg-indigo-500')}`} />
                  <span className="text-[10px] font-black uppercase tracking-widest">
                    {g.type === 'celula' ? 'Célula' : (g.type === 'ministério' ? 'Ministério' : 'Grupo de Oração')}
                  </span>
                </div>
                <h3 className="font-black text-gray-900 text-2xl leading-tight tracking-tight">{g.name}</h3>
                {!isGroupActive(g) && <div className="mt-2"><GroupInactiveBadge group={g} /></div>}
              </div>
              <div className="bg-white/80 backdrop-blur-sm px-4 py-2 rounded-2xl border border-gray-100 shadow-sm text-center min-w-[100px]">
                <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mb-0.5">Código</p>
                <p className="font-mono font-black text-indigo-600 text-lg tracking-widest">{g.joinCode}</p>
              </div>
            </div>

            <div className="space-y-4 relative z-10">
              <div className="flex items-center gap-4 text-sm text-gray-600 font-bold">
                <div className="w-10 h-10 bg-gray-50 rounded-2xl flex items-center justify-center text-gray-400 border border-gray-100">
                  <MapPin size={18} />
                </div>
                <span>{missions.find(m => m.id === g.missionId)?.name || 'N/A'}</span>
              </div>
              <div className="flex items-center gap-4 text-sm text-gray-600 font-bold">
                <div className="w-10 h-10 bg-gray-50 rounded-2xl flex items-center justify-center text-gray-400 border border-gray-100">
                  <Calendar size={18} />
                </div>
                <span>Criado em {format(safeToDate(g.createdAt)!, 'dd/MM/yyyy')}</span>
              </div>
            </div>

            {canEditGroup(g) && (
              <div className="mt-8 pt-8 border-t border-gray-50 flex justify-end gap-3 relative z-10">
                <button 
                  onClick={() => onEdit(g)} 
                  className="p-3 bg-white text-indigo-600 rounded-2xl hover:bg-indigo-50 border border-gray-50 shadow-sm transition-all"
                  title="Editar"
                >
                  <Edit2 size={20} />
                </button>
                <button 
                  onClick={() => onDelete(g.id)} 
                  className="p-3 bg-white text-red-600 rounded-2xl hover:bg-red-50 border border-gray-50 shadow-sm transition-all"
                  title="Excluir"
                >
                  <Trash2 size={20} />
                </button>
              </div>
            )}
          </motion.div>
        ))}
      </div>
    </div>
  );
};

const UsersView = ({ users, groups, missions, onEdit, onDelete, onSync, isAdmin }: { 
  users: UserProfile[], 
  groups: Group[],
  missions: Mission[],
  onEdit: (u: UserProfile) => void,
  onDelete?: (u: UserProfile) => void,
  onSync?: () => void,
  isAdmin: boolean
}) => {
  const [confirmingId, setConfirmingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (confirmingId) {
      const timer = setTimeout(() => setConfirmingId(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [confirmingId]);

  return (
    <div className="space-y-10 pb-10">
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <div>
          <div className="flex items-center gap-4 mb-2">
            <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-200">
              <Users className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-4xl font-black text-gray-900 tracking-tighter">Gestão de Usuários</h2>
          </div>
          <p className="text-gray-500 font-medium text-lg">Nomeie coordenadores e gerencie permissões globais do sistema.</p>
        </div>
        {isAdmin && onSync && (
          <button 
            onClick={onSync}
            className="flex items-center gap-3 bg-white text-indigo-600 px-8 py-5 rounded-[2rem] font-black uppercase tracking-[0.2em] text-xs shadow-xl shadow-indigo-100 hover:bg-indigo-50 transition-all border-2 border-indigo-50 active:scale-95"
          >
            <RefreshCw className="w-5 h-5 mr-1" />
            Sincronizar com Membros
          </button>
        )}
      </header>

      <div className="bg-white rounded-[3.5rem] shadow-sm border border-gray-100 overflow-hidden relative group">
        <div className="absolute top-0 right-0 w-64 h-64 -mr-32 -mt-32 bg-indigo-600/5 rounded-full blur-3xl" />
        <DraggableScrollContainer className="relative z-10">
          <table className="w-full text-left border-collapse min-w-[1000px]">
            <thead>
              <tr className="bg-gray-50/50 border-b border-gray-100">
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Usuário</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Grupo / Missão</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Dados de Membro</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Função Sistema</th>
                <th className="sticky right-0 z-20 bg-gray-50 px-4 sm:px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {users.map((u, idx) => (
                <motion.tr 
                  key={u.uid} 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.05 }}
                  className="hover:bg-indigo-50/20 transition-colors group/row"
                >
                  <td className="px-10 py-8">
                    <div className="flex items-center gap-5">
                      <div className="relative p-1 bg-white rounded-3xl shadow-xl border border-gray-100 group-hover/row:scale-105 transition-transform duration-500">
                        <img 
                          src={u.photoURL || `https://ui-avatars.com/api/?name=${u.displayName}&background=6366f1&color=fff&bold=true`} 
                          className="w-16 h-16 rounded-2xl object-cover shadow-inner" 
                          alt="" 
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-emerald-500 border-4 border-white rounded-full shadow-lg" />
                      </div>
                      <div>
                        <p className="font-black text-gray-900 text-xl leading-tight tracking-tight">{u.displayName || 'Sem nome'}</p>
                        <p className="text-sm font-bold text-gray-400 mt-1">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-10 py-8">
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-gray-300" />
                        <p className="text-sm font-black text-gray-700 tracking-tight">
                          {groups.find(g => g.id === u.groupId)?.name || '-'}
                          {groups.find(g => g.id === u.groupId)?.joinCode && (
                            <span className="ml-2 text-[10px] text-gray-400 font-mono">#{groups.find(g => g.id === u.groupId)?.joinCode}</span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                        <p className="text-sm font-black text-indigo-600 tracking-tight">
                          {missions.find(m => m.id === u.missionId)?.name || '-'}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-10 py-8 text-sm font-bold text-gray-600">
                    <div className="space-y-1">
                      <p className="uppercase">{isCommunityMember(u.memberType) ? u.memberType : 'Obra'}</p>
                      <p className="text-[10px] text-gray-400 uppercase">{u.status || 'Frequente'}</p>
                      {u.instagram && <p className="text-[10px] text-indigo-500">{u.instagram}</p>}
                      {u.formativeLevel && (
                        <p className="text-[10px] text-emerald-600 font-black">{u.formativeLevel}</p>
                      )}
                    </div>
                  </td>
                  <td className="px-10 py-8">
                    <div className={`px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-widest border w-fit shadow-sm ${
                      u.role === 'admin' ? 'bg-red-50 text-red-600 border-red-100' :
                      u.role === 'coordinator' ? 'bg-amber-50 text-amber-600 border-amber-100' :
                      u.role === 'pastor' ? 'bg-indigo-50 text-indigo-600 border-indigo-100' :
                      'bg-gray-50 text-gray-600 border-gray-100'
                    }`}>
                      {getRoleLabel(u.role)}
                    </div>
                  </td>
                  <td className="sticky right-0 z-10 bg-white group-hover/row:bg-indigo-50 px-4 sm:px-10 py-8 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.12)]">
                    <div className="flex justify-center gap-3 sm:gap-5">
                      {isAdmin && (
                        <>
                          <button 
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              onEdit(u);
                            }}
                            className="w-12 h-12 sm:w-16 sm:h-16 shrink-0 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center hover:bg-indigo-100 transition-all shadow-sm active:scale-95 group/btn"
                            title="Editar Usuário"
                          >
                            <Edit2 className="w-7 h-7 group-hover/btn:scale-110 transition-transform" />
                          </button>
                          {onDelete && (
                            <button 
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (confirmingId === u.uid) {
                                  onDelete(u);
                                  setConfirmingId(null);
                                } else {
                                  setConfirmingId(u.uid);
                                }
                              }}
                              className={`w-12 h-12 sm:w-16 sm:h-16 shrink-0 rounded-2xl flex items-center justify-center transition-all shadow-sm active:scale-95 group/btn ${
                                confirmingId === u.uid 
                                  ? 'bg-amber-500 text-white animate-pulse' 
                                  : 'bg-red-50 text-red-600 hover:bg-red-100'
                              }`}
                              title={confirmingId === u.uid ? "Confirmar Exclusão?" : "Excluir Usuário"}
                            >
                              {confirmingId === u.uid ? (
                                <AlertCircle className="w-7 h-7" />
                              ) : (
                                <Trash2 className="w-7 h-7 group-hover/btn:scale-110 transition-transform" />
                              )}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </DraggableScrollContainer>
      </div>
    </div>
  );
};

const EditUserView = ({ user, groups, missions, meetings, onClose, onSave, onDelete, currentUserRole }: {
  user: UserProfile,
  groups: Group[],
  missions: Mission[],
  meetings: Meeting[],
  onClose: () => void,
  onSave: (data: Partial<UserProfile>) => void,
  onDelete?: () => void,
  currentUserRole: UserRole
}) => {
  const [formData, setFormData] = useState({
    displayName: user.displayName || '',
    photoURL: user.photoURL || '',
    role: user.role,
    missionId: user.missionId || '',
    regional: user.regional || '',
    groupId: user.groupId || '',
    phone: user.phone || '',
    status: user.status || 'frequente',
    memberType: user.memberType || 'obra',
    formativeLevel: user.formativeLevel || 'P1',
    birthDate: user.birthDate ? formatDateToDb(user.birthDate) : null
  });

  const canChangeMission = currentUserRole === 'admin';
  const canPromoteToAdmin = currentUserRole === 'admin';

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4 mb-8">
        <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full transition-all text-gray-400">
          <ArrowLeft size={24} />
        </button>
        <h2 className="text-3xl font-black text-gray-900">Editar Usuário</h2>
      </div>

      <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100">
        <div className="space-y-6">
          <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-2xl mb-6">
            <div className="relative group">
              <img src={formData.photoURL || `https://ui-avatars.com/api/?name=${formData.displayName}`} className="w-12 h-12 rounded-full object-cover" alt="" />
              <label className="absolute -bottom-1 -right-1 bg-indigo-600 text-white p-1 rounded-full cursor-pointer shadow-lg hover:bg-indigo-700 transition-all">
                <Camera className="w-3 h-3" />
                <input 
                  type="file" 
                  className="hidden" 
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.size > 512000) return alert("A imagem deve ter menos de 500KB.");
                    const reader = new FileReader();
                    reader.onloadend = () => {
                      setFormData({ ...formData, photoURL: reader.result as string });
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </div>
            <div className="flex-1">
              <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">Nome do Usuário</label>
              <input 
                type="text"
                value={formData.displayName}
                onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none text-sm font-bold"
                placeholder="Nome completo"
              />
            </div>
          </div>

          <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Função no Sistema</label>
            <select 
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
              value={formData.role}
              onChange={(e) => setFormData({ ...formData, role: e.target.value as UserRole })}
            >
              <option value="member">Membro</option>
              <option value="coordinator">Coordenador de Missão</option>
              {canPromoteToAdmin && <option value="regional_coordinator">Coordenador Regional</option>}
              {canPromoteToAdmin && <option value="admin">Administrador</option>}
            </select>
          </div>

          {formData.role === 'regional_coordinator' && (
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Regional</label>
              <select 
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                value={formData.regional}
                onChange={(e) => setFormData({ ...formData, regional: e.target.value })}
              >
                <option value="">Selecione uma Regional</option>
                {Array.from(new Set(missions.map(m => m.regional).filter(Boolean))).map(r => (
                  <option key={r} value={r!}>{r}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Telefone</label>
            <input 
              type="text" 
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.phone || ''}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              placeholder="(00) 00000-0000"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Data de Nascimento</label>
            <input 
              type="date" 
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.birthDate || ''}
              onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Missão</label>
            <select 
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.missionId}
              onChange={(e) => setFormData({ ...formData, missionId: e.target.value })}
              disabled={!canChangeMission}
            >
              <option value="">Nenhuma</option>
              {missions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Grupo</label>
            <select 
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.groupId}
              onChange={(e) => setFormData({ ...formData, groupId: e.target.value })}
            >
              <option value="">Nenhum</option>
              {groups.filter(g => !formData.missionId || g.missionId === formData.missionId).map(g => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Tipo de Membro</label>
              <select 
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                value={formData.memberType}
                onChange={(e) => {
                  const newType = e.target.value as MemberType;
                  let newLevel = formData.formativeLevel;
                  // Reset level if moving to 'obra' or between community types if current isn't valid
                  if (newType === 'obra') newLevel = null;
                  else if (newType === 'CAL' && !FORMATIVE_LEVELS_CAL.includes(newLevel || '')) newLevel = 'P1';
                  else if (newType === 'CV' && !FORMATIVE_LEVELS_CV.includes(newLevel || '')) newLevel = 'D1';
                  
                  setFormData({ ...formData, memberType: newType, formativeLevel: newLevel });
                }}
              >
                <option value="obra">Obra</option>
                <option value="CV">CV</option>
                <option value="CAL">Cal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Status</label>
              <select 
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value as MemberStatus })}
              >
                <option value="frequente">Frequente</option>
                <option value="flutuante">Flutuante</option>
                <option value="evadido">Evadido</option>
                <option value="desligado">Desligado</option>
              </select>
            </div>
          </div>

          {(isCommunityMember(formData.memberType) || formData.memberType === 'obra') && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Nível Formativo</label>
                <select 
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
                  value={formData.formativeLevel || ''}
                  onChange={(e) => setFormData({ ...formData, formativeLevel: e.target.value as FormativeLevel })}
                >
                  <option value="">Selecionar Nível</option>
                  {(formData.memberType === 'CV' ? FORMATIVE_LEVELS_CV : FORMATIVE_LEVELS_CAL).map(lvl => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                  {formData.memberType === 'obra' && FORMATIVE_LEVELS_CV.map(lvl => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="pt-6 border-t border-gray-100">
            <h3 className="text-sm font-black text-gray-900 uppercase tracking-widest mb-4 flex items-center gap-2">
              <Award className="w-4 h-4 text-indigo-600" />
              Histórico de Pregações
            </h3>
            <div className="space-y-3">
              {meetings.filter(m => m.preacherId === user.uid).length > 0 ? (
                meetings
                  .filter(m => m.preacherId === user.uid)
                  .sort((a, b) => safeToDate(b.date)!.getTime() - safeToDate(a.date)!.getTime())
                  .map(m => (
                    <div key={m.id} className="p-4 bg-gray-50 rounded-2xl border border-gray-100">
                      <p className="text-xs font-black text-indigo-600 uppercase tracking-tighter mb-1">
                        {format(safeToDate(m.date)!, 'dd/MM/yyyy')} • {m.type}
                      </p>
                      <p className="font-bold text-gray-900 leading-tight">{m.theme}</p>
                      <p className="text-[10px] text-gray-500 mt-1">
                        {groups.find(g => g.id === m.groupId)?.name || 'Grupo desconhecido'}
                      </p>
                    </div>
                  ))
              ) : (
                <div className="text-center py-8 bg-gray-50 rounded-3xl border-2 border-dashed border-gray-100">
                  <p className="text-xs font-bold text-gray-400">Nenhuma pregação registrada.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-10 flex gap-4">
          <button onClick={onClose} className="flex-1 px-6 py-4 rounded-xl font-bold text-gray-500 hover:bg-gray-100 transition-all text-sm uppercase tracking-widest">Cancelar</button>
          
          {onDelete && (
            <button 
              onClick={onDelete}
              className="px-6 py-4 rounded-xl font-bold bg-red-50 text-red-600 hover:bg-red-100 transition-all text-sm uppercase tracking-widest flex items-center justify-center gap-2"
              title="Excluir Usuário"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          )}

          <button 
            onClick={() => onSave({
              ...formData,
              birthDate: formData.birthDate || null
            })}
            className="flex-[2] bg-indigo-600 text-white px-6 py-4 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 text-sm uppercase tracking-widest"
          >
            Salvar Alterações
          </button>
        </div>
      </div>
    </div>
  );
};

const MissionsView = ({ missions, users, onAdd, onEdit, onDelete, isAdmin, isRegional, members, communions, onMissionClick }: { 
  missions: Mission[], 
  users: UserProfile[],
  onAdd: () => void, 
  onEdit: (m: Mission) => void, 
  onDelete: (id: string) => void,
  isAdmin: boolean,
  isRegional: boolean,
  members: Member[],
  communions: Communion[],
  onMissionClick?: (missionId: string) => void
}) => {
  const [selectedRegional, setSelectedRegional] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const currentMonth = format(new Date(), 'yyyy-MM');
  const activeStatuses: MemberStatus[] = ['frequente', 'flutuante', 'evadido'];
  
  const regionals = Array.from(new Set(missions.map(m => m.regional).filter(Boolean)));
  
  const filteredMissions = missions
    .filter(m => {
      const regionalMatch = selectedRegional === 'all' || m.regional === selectedRegional;
      const nameMatch = m.name.toLowerCase().includes(searchTerm.toLowerCase());
      return regionalMatch && nameMatch;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const getMissionStats = (missionId: string) => {
    const missionMembers = members.filter(m => m.missionId === missionId);
    const activeMissionMembers = missionMembers.filter(m => activeStatuses.includes(m.status)).length;
    const missionCommunions = communions.filter(c => c.missionId === missionId);
    const uniqueContributors = new Set(
      missionCommunions
        .filter(c => c.month === currentMonth || (c.date && format(safeToDate(c.date)!, 'yyyy-MM') === currentMonth))
        .map(c => c.memberId)
    ).size;
    const percentage = activeMissionMembers > 0 ? (uniqueContributors / activeMissionMembers) * 100 : 0;
    return { percentage, uniqueContributors, activeMissionMembers };
  };

  return (
    <div className="space-y-10 pb-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <header>
          <div className="flex items-center gap-4 mb-2">
            <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-200">
              <MapPin className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-4xl font-black text-gray-900 tracking-tighter">Missões</h2>
          </div>
          <p className="text-gray-500 font-medium">Gerencie as unidades territoriais do Way of peace (WOP).</p>
        </header>
        
        <div className="flex flex-wrap items-center gap-4">
          <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 w-full sm:w-64">
            <Search className="w-4 h-4 text-gray-400" />
            <input 
              type="text"
              placeholder="Buscar missão..."
              className="text-sm font-medium text-gray-900 bg-transparent border-none focus:ring-0 outline-none w-full"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="bg-white px-6 py-3 rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3 group">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Filtrar Regional</span>
            <select 
              className="text-sm font-black text-indigo-600 bg-transparent border-none focus:ring-0 cursor-pointer outline-none"
              value={selectedRegional}
              onChange={(e) => setSelectedRegional(e.target.value)}
            >
              <option value="all">Todas as Regionais</option>
              {regionals.map(r => (
                <option key={r} value={r!}>{r}</option>
              ))}
            </select>
          </div>

          {isAdmin && (
            <button 
              onClick={onAdd}
              className="bg-indigo-600 text-white px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-3 hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100 group"
            >
              <Plus className="w-5 h-5 group-hover:rotate-90 transition-transform" />
              Nova Missão
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {filteredMissions.map((m) => (
          <motion.div 
            key={m.id}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            onClick={() => onMissionClick?.(m.id)}
            className="bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 hover:shadow-2xl hover:-translate-y-1 transition-all group relative overflow-hidden cursor-pointer"
          >
            <div className="absolute top-0 right-0 w-48 h-48 -mr-16 -mt-16 bg-indigo-600/5 rounded-full blur-3xl group-hover:bg-indigo-600/10 transition-colors" />
            
            <div className="flex justify-between items-start mb-8 relative z-10">
              <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-[1.5rem] flex items-center justify-center shadow-sm border border-indigo-100 group-hover:scale-110 transition-transform">
                <MapPin className="w-8 h-8" />
              </div>
              <div className="flex gap-2">
                {(isAdmin || isRegional) && (
                  <button 
                    onClick={(e) => { e.stopPropagation(); onEdit(m); }} 
                    className="p-3 bg-white text-indigo-600 rounded-2xl hover:bg-indigo-50 border border-gray-50 shadow-sm transition-all"
                    title="Editar Missão"
                  >
                    <Edit2 className="w-5 h-5" />
                  </button>
                )}
                {isAdmin && (
                  <button 
                    onClick={(e) => { e.stopPropagation(); onDelete(m.id); }} 
                    className="p-3 bg-white text-red-600 rounded-2xl hover:bg-red-50 border border-gray-50 shadow-sm transition-all"
                    title="Excluir Missão"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
            
            <div className="relative z-10">
              <h4 className="text-2xl font-black text-gray-900 mb-2 tracking-tight">{m.name}</h4>
              {m.regional && (
                <div className="inline-flex items-center gap-2 px-3 py-1 bg-indigo-50 rounded-lg mb-6">
                  <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
                  <p className="text-indigo-600 text-[10px] font-black uppercase tracking-widest">{m.regional}</p>
                </div>
              )}

              {/* Mission Stats */}
              <div className="mb-8 p-6 bg-gray-50 rounded-[2rem] border border-gray-100">
                {(() => {
                  const stats = getMissionStats(m.id);
                  return (
                    <div className="space-y-4">
                      <div className="flex justify-between items-end mb-2">
                        <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">Fidelidade {format(new Date(), 'MM/yyyy')}</p>
                        <p className="text-xl font-black text-indigo-600">{stats.percentage.toFixed(1)}%</p>
                      </div>
                      <div className="h-2 bg-white rounded-full overflow-hidden shadow-inner">
                        <motion.div 
                          initial={{ width: 0 }}
                          whileInView={{ width: `${stats.percentage}%` }}
                          viewport={{ once: true }}
                          transition={{ duration: 1, ease: "easeOut" }}
                          className={`h-full ${stats.percentage >= 80 ? 'bg-green-500' : stats.percentage >= 50 ? 'bg-indigo-500' : 'bg-orange-500'}`}
                        />
                      </div>
                      <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">
                        {stats.uniqueContributors} de {stats.activeMissionMembers} membros ativos
                      </p>
                    </div>
                  );
                })()}
              </div>
              
              <div className="pt-8 border-t border-gray-50 flex items-center gap-4">
                <div className="w-12 h-12 bg-gray-50 rounded-2xl flex items-center justify-center text-gray-400 border border-gray-100">
                  <LucideUser size={20} />
                </div>
                <div>
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Coordenador</p>
                  <p className="text-sm font-bold text-gray-700">
                    {users.find(u => u.uid === m.coordinatorId)?.displayName || 'Não atribuído'}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
};

// --- Modals ---

const MeetingFormView = ({ onClose, onSave, initialData, groups = [], missions = [], isAdmin, userProfile, users }: { 
  onClose: () => void, 
  onSave: (data: any) => void,
  initialData?: Meeting,
  groups?: Group[],
  missions?: Mission[],
  isAdmin?: boolean,
  userProfile?: UserProfile,
  users: UserProfile[]
}) => {
  const [formData, setFormData] = useState({ 
    theme: initialData?.theme || '', 
    type: initialData?.type || 'formação',
    date: initialData?.date ? format(safeToDate(initialData.date)!, "yyyy-MM-dd'T'HH:mm") : '', 
    preacher: initialData?.preacher || '', 
    preacherId: initialData?.preacherId || '',
    description: initialData?.description || '',
    missionId: initialData?.missionId || userProfile?.missionId || '',
    groupId: initialData?.groupId || '',
    links: Array.isArray(initialData?.links) ? initialData.links : [],
    videoUrls: Array.isArray(initialData?.videoUrls) ? initialData.videoUrls : []
  });
  const [newLink, setNewLink] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Filter missions based on access
  const accessibleMissions = missions.filter(m => {
    if (isAdmin) return true;
    if (userProfile?.role === 'regional_coordinator') return m.regional === userProfile.regional;
    return m.id === userProfile?.missionId;
  });

  // Filter groups based on selected mission
  const filteredGroups = groups.filter(g => g.missionId === formData.missionId);

  // Available meeting types logic
  const availableTypes: MeetingType[] = formData.groupId 
    ? ['formação', 'oração', 'assembleia', 'convivência/lazer']
    : ['assembleia', 'convivência/lazer'];

  // Sync type with groupId availability
  useEffect(() => {
    if (!formData.groupId && !['assembleia', 'convivência/lazer'].includes(formData.type)) {
      setFormData(prev => ({ ...prev, type: 'assembleia' }));
    }
  }, [formData.groupId, formData.type]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) { // 50MB limit for demo
      setError("O arquivo é muito grande. Limite de 50MB.");
      return;
    }

    setIsUploading(true);
    try {
      const fileName = `${Date.now()}_${file.name}`;
      const { error: uploadError } = await supabase.storage
        .from('medias')
        .upload(`meetings/${fileName}`, file);
      
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('medias')
        .getPublicUrl(`meetings/${fileName}`);

      setFormData(prev => ({
        ...prev,
        videoUrls: [...prev.videoUrls, publicUrl]
      }));
    } catch (err) {
      console.error("Upload error:", err);
      setError("Falha ao fazer upload do arquivo.");
    } finally {
      setIsUploading(false);
    }
  };

  const addLink = () => {
    if (!newLink) return;
    if (!newLink.startsWith('http')) {
      setError("O link deve começar com http:// ou https://");
      return;
    }
    setFormData(prev => ({
      ...prev,
      links: [...prev.links, newLink]
    }));
    setNewLink('');
    setError(null);
  };

  const removeLink = (idx: number) => {
    setFormData(prev => ({
      ...prev,
      links: prev.links.filter((_, i) => i !== idx)
    }));
  };

  const removeVideo = (idx: number) => {
    setFormData(prev => ({
      ...prev,
      videoUrls: prev.videoUrls.filter((_, i) => i !== idx)
    }));
  };

  return (
    <div className="max-w-4xl mx-auto bg-white rounded-[2.5rem] shadow-sm border border-gray-100 overflow-hidden">
      <div className="bg-indigo-600 p-8 text-white flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-black">{initialData ? 'Editar Encontro' : 'Novo Encontro'}</h2>
          <p className="opacity-80 font-medium">Preencha os detalhes do encontro do grupo.</p>
        </div>
        <button onClick={onClose} className="p-3 bg-white/10 hover:bg-white/20 rounded-2xl transition-all">
          <X size={24} />
        </button>
      </div>

      <div className="p-8 md:p-12">
        {error && (
          <div className="mb-8 p-4 bg-red-50 text-red-600 rounded-2xl text-sm font-bold border border-red-100 flex items-center gap-3">
            <AlertCircle className="w-5 h-5" />
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-6">
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Missão</label>
              <select 
                className="w-full px-5 py-4 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold text-gray-700"
                value={formData.missionId}
                onChange={e => setFormData({ ...formData, missionId: e.target.value, groupId: '' })}
              >
                <option value="">Selecione uma missão</option>
                {accessibleMissions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Grupo / Célula (Opcional)</label>
              <select 
                className="w-full px-5 py-4 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold text-gray-700"
                value={formData.groupId}
                onChange={e => setFormData({ ...formData, groupId: e.target.value })}
                disabled={!formData.missionId}
              >
                <option value="">Evento de Missão (Sem Grupo específico)</option>
                {filteredGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Tipo de Evento</label>
              <div className="flex flex-wrap gap-2">
                {availableTypes.map(t => (
                  <button
                    key={t}
                    onClick={() => setFormData({ ...formData, type: t })}
                    className={`px-6 py-3 rounded-xl text-sm font-bold capitalize transition-all ${
                      formData.type === t 
                        ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-100' 
                        : 'bg-gray-50 text-gray-500 hover:bg-gray-100'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {!formData.groupId && (
                <p className="mt-2 text-[10px] font-bold text-indigo-500 uppercase tracking-widest">
                  Eventos de missão (sem grupo) são restritos à categoria Assembleia.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Tema do Encontro</label>
              <input 
                type="text" 
                className="w-full px-5 py-4 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold"
                placeholder="Ex: O Amor de Deus"
                value={formData.theme}
                onChange={e => setFormData({ ...formData, theme: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Data e Hora</label>
              <input 
                type="datetime-local" 
                className="w-full px-5 py-4 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold"
                value={formData.date}
                onChange={e => setFormData({ ...formData, date: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Pregador / Responsável</label>
              <div className="space-y-3">
                <select 
                  className="w-full px-5 py-4 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold text-gray-700"
                  value={formData.preacherId}
                  onChange={e => {
                    const uid = e.target.value;
                    const u = users.find(user => user.uid === uid);
                    setFormData({ 
                      ...formData, 
                      preacherId: uid, 
                      preacher: u ? u.displayName : formData.preacher 
                    });
                  }}
                >
                  <option value="">Marcar Usuário (Opcional)</option>
                  {users.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '')).map(u => (
                    <option key={u.uid} value={u.uid}>{u.displayName}</option>
                  ))}
                </select>
                <input 
                  type="text" 
                  className="w-full px-5 py-4 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold"
                  placeholder="Nome do pregador (caso não seja usuário)"
                  value={formData.preacher}
                  onChange={e => setFormData({ ...formData, preacher: e.target.value })}
                />
              </div>
            </div>
          </div>

          <div className="space-y-6">
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Descrição / Notas</label>
            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden focus-within:ring-4 focus-within:ring-indigo-50 transition-all">
              <ReactQuill 
                theme="snow"
                value={formData.description}
                onChange={val => setFormData({ ...formData, description: val })}
                placeholder="Detalhes sobre o encontro..."
                className="bg-white min-h-[150px]"
                modules={{
                  toolbar: [
                    [{ 'header': [1, 2, false] }],
                    ['bold', 'italic', 'underline', 'strike'],
                    [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                    ['link', 'clean']
                  ],
                }}
              />
            </div>
          </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Links Úteis (Drive, PDF, etc)</label>
              <div className="flex gap-2 mb-4">
                <input 
                  type="text" 
                  className="flex-1 px-5 py-4 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold"
                  placeholder="https://..."
                  value={newLink}
                  onChange={e => setNewLink(e.target.value)}
                />
                <button 
                  onClick={addLink}
                  className="p-4 bg-indigo-600 text-white rounded-2xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100"
                >
                  <Plus size={24} />
                </button>
              </div>
              <div className="space-y-2">
                {formData.links.map((link, i) => (
                  <div key={i} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <span className="text-xs font-bold text-indigo-600 truncate max-w-[200px]">{link}</span>
                    <button onClick={() => removeLink(i)} className="text-red-500 hover:bg-red-50 p-1 rounded-lg"><Trash2 size={16} /></button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Vídeos / Materiais (Upload)</label>
              <div className="relative">
                <input 
                  type="file" 
                  accept="video/*,application/pdf"
                  onChange={handleFileUpload}
                  className="hidden"
                  id="video-upload"
                  disabled={isUploading}
                />
                <label 
                  htmlFor="video-upload"
                  className={`flex items-center justify-center gap-3 p-8 border-2 border-dashed border-gray-200 rounded-[2rem] cursor-pointer hover:border-indigo-400 hover:bg-indigo-50 transition-all ${isUploading ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  {isUploading ? (
                    <div className="flex items-center gap-3 text-indigo-600 font-bold">
                      <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                      Enviando...
                    </div>
                  ) : (
                    <div className="text-center">
                      <Video className="w-8 h-8 text-indigo-400 mx-auto mb-2" />
                      <p className="text-sm font-bold text-gray-500">Clique para enviar vídeo ou PDF</p>
                      <p className="text-[10px] text-gray-400 mt-1">Limite de 50MB</p>
                    </div>
                  )}
                </label>
              </div>
              <div className="mt-4 space-y-2">
                {formData.videoUrls.map((url, i) => (
                  <div key={i} className="flex items-center justify-between p-3 bg-indigo-50 rounded-xl border border-indigo-100">
                    <span className="text-xs font-bold text-indigo-600 truncate max-w-[200px]">Material #{i+1}</span>
                    <button onClick={() => removeVideo(i)} className="text-red-500 hover:bg-red-50 p-1 rounded-lg"><Trash2 size={16} /></button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-gray-100 flex gap-4">
          <button 
            onClick={onClose}
            className="flex-1 px-8 py-5 rounded-2xl font-black text-gray-500 hover:bg-gray-50 transition-all"
          >
            Cancelar
          </button>
          <button 
            disabled={loading}
            onClick={async () => {
              if (formData.theme && formData.date) {
                setLoading(true);
                setError(null);
                try {
                  const dateObj = new Date(formData.date);
                  if (isNaN(dateObj.getTime())) {
                    setError("Data inválida.");
                    setLoading(false);
                    return;
                  }
                  await onSave({
                    ...formData,
                    date: dateObj
                  });
                } catch (e: any) {
                  console.error("Erro ao processar salvamento:", e);
                  setError(e.message || "Erro ao salvar o encontro.");
                  setLoading(false);
                }
              } else {
                setError("Por favor, preencha o tema e a data.");
                // Scroll to top to show error
                const container = document.querySelector('.overflow-y-auto');
                if (container) container.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            className={`flex-[2] text-white px-8 py-5 rounded-2xl font-black transition-all shadow-xl shadow-indigo-100 flex items-center justify-center gap-3 ${
              loading ? 'bg-indigo-400 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {loading ? (
              <>
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Salvando...
              </>
            ) : (
              initialData ? 'Salvar Alterações' : 'Criar Encontro'
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

const AddMemberModal = ({ onClose, onSave, editingItem, groups, missions, isAdmin, userProfile }: { 
  onClose: () => void, 
  onSave: (data: any) => void, 
  editingItem: Member | null,
  groups: Group[],
  missions: Mission[],
  isAdmin: boolean,
  userProfile: UserProfile
}) => {
  const [formData, setFormData] = useState({
    name: editingItem?.name || '',
    phone: editingItem?.phone || '',
    photoURL: editingItem?.photoURL || '',
    birthDate: formatDateToDb(editingItem?.birthDate),
    status: editingItem?.status || 'frequente',
    type: editingItem?.type || 'obra',
    role: editingItem?.role || '',
    formativeLevel: editingItem?.formativeLevel || '',
    groupId: editingItem?.groupId || '',
    ministryId: editingItem?.ministryId || '',
    missionId: editingItem?.missionId || userProfile.missionId || ''
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={editingItem ? 'Editar Membro' : 'Novo Membro'}
      size="lg"
      footer={
        <ModalActions
          onCancel={onClose}
          onConfirm={() => onSave({
            ...formData,
            birthDate: formData.birthDate
          })}
          confirmLabel="Salvar"
          disabled={!formData.name || (isAdmin && !formData.missionId) || (formData.type !== 'obra' && !formData.formativeLevel)}
        />
      }
    >
        
        <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-2xl mb-8">
          <div className="relative group">
            <div className="w-20 h-20 bg-white rounded-2xl flex items-center justify-center border-2 border-dashed border-gray-200 overflow-hidden group-hover:border-indigo-400 transition-all">
              {formData.photoURL ? (
                <img src={formData.photoURL} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
              ) : (
                <Camera className="w-8 h-8 text-gray-300" />
              )}
            </div>
            <label className="absolute -bottom-2 -right-2 bg-indigo-600 text-white p-2 rounded-xl cursor-pointer shadow-lg hover:bg-indigo-700 transition-all">
              <Upload className="w-4 h-4" />
              <input 
                type="file" 
                className="hidden" 
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 512000) return alert("A imagem deve ter menos de 500KB.");
                  const reader = new FileReader();
                  reader.onloadend = () => {
                    setFormData({ ...formData, photoURL: reader.result as string });
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
          </div>
          <div className="flex-1">
            <h4 className="text-sm font-black text-gray-900 leading-tight">Foto do Perfil</h4>
            <p className="text-xs text-gray-500 font-bold mt-1">Carregue uma imagem quadrada (máx. 500KB)</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Nome Completo</label>
            <input 
              type="text" 
              value={formData.name || ''}
              onChange={(e) => setFormData({...formData, name: e.target.value})}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              placeholder="Ex: João Silva"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Telefone (WhatsApp)</label>
            <input 
              type="text" 
              value={formData.phone || ''}
              onChange={(e) => setFormData({...formData, phone: e.target.value})}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              placeholder="Ex: 85999999999"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Data de Nascimento</label>
            <input 
              type="date" 
              value={formData.birthDate || ''}
              onChange={(e) => setFormData({...formData, birthDate: e.target.value})}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Status (Automático)</label>
            <select 
              value={formData.status || 'frequente'}
              onChange={(e) => setFormData({...formData, status: e.target.value as any})}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-gray-50 font-bold"
            >
              <option value="frequente">Frequente</option>
              <option value="flutuante">Flutuante</option>
              <option value="evadido">Evadido</option>
              <option value="desligado">Desligado (Manual)</option>
            </select>
            <p className="text-[10px] text-gray-400 mt-1 uppercase font-bold tracking-tight">O status é calculado pela frequência, exceto 'Desligado'.</p>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Tipo</label>
            <select 
              value={formData.type || 'obra'}
              onChange={(e) => {
                const newType = e.target.value as MemberType;
                let newLevel = formData.formativeLevel;
                if (newType === 'CAL' && !FORMATIVE_LEVELS_CAL.includes(newLevel || '')) newLevel = 'P1';
                else if (newType === 'CV' && !FORMATIVE_LEVELS_CV.includes(newLevel || '')) newLevel = 'D1';
                setFormData({...formData, type: newType, formativeLevel: newLevel});
              }}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
            >
              <option value="obra">Obra</option>
              <option value="CV">CV</option>
              <option value="CAL">Cal</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Função</label>
            <input 
              type="text" 
              value={formData.role || ''}
              onChange={(e) => setFormData({...formData, role: e.target.value})}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              placeholder="Ex: Coordenador"
            />
          </div>
          {(formData.type === 'CAL' || formData.type === 'obra' || formData.type === 'CV') && (
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Nível Formativo</label>
              <select 
                value={formData.formativeLevel || ''}
                onChange={(e) => setFormData({...formData, formativeLevel: e.target.value as any})}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
              >
                <option value="">Selecione o nível</option>
                {(formData.type === 'CV' ? FORMATIVE_LEVELS_CV : FORMATIVE_LEVELS_CAL).map(level => (
                  <option key={level} value={level}>{level}</option>
                ))}
                {formData.type === 'obra' && FORMATIVE_LEVELS_CV.map(level => (
                  <option key={level} value={level}>{level}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">
              {formData.type === 'obra' ? 'Grupo de Oração' : 'Célula'}
            </label>
            <select 
              value={formData.groupId || ''}
              onChange={(e) => {
                const gid = e.target.value;
                const selectedGroup = groups.find(g => g.id === gid);
                let newType = formData.type;
                if (selectedGroup) {
                  if (selectedGroup.type === 'grupo') newType = 'obra';
                  else if (selectedGroup.type === 'celula') newType = 'CV';
                }
                setFormData({...formData, groupId: gid, type: newType});
              }}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
            >
              <option value="">Selecionar {formData.type === 'obra' ? 'Grupo' : 'Célula'}</option>
              {groups.filter(g => {
                // Filter by mission
                if (formData.missionId && g.missionId !== formData.missionId) return false;
                
                if (formData.type === 'obra') return g.type === 'grupo';
                return g.type === 'celula';
              }).map(g => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Ministério</label>
            <select 
              value={formData.ministryId || ''}
              onChange={(e) => setFormData({...formData, ministryId: e.target.value})}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
            >
              <option value="">Selecionar Ministério</option>
              {groups.filter(g => {
                if (formData.missionId && g.missionId !== formData.missionId) return false;
                return g.type === 'ministério';
              }).map(g => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>
          {isAdmin && (
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Missão (Obrigatório)</label>
              <select 
                required
                value={formData.missionId || ''}
                onChange={(e) => setFormData({...formData, missionId: e.target.value})}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              >
                <option value="">Selecionar Missão</option>
                {missions.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>
    </Modal>
  );
};

const AddGroupModal = ({ onClose, onSave, missions, users, userProfile, initialData }: { 
  onClose: () => void, 
  onSave: (name: string, missionId: string, type: 'grupo' | 'celula' | 'ministério', leaderId: string, leaderRole: string) => void,
  missions: Mission[],
  users: UserProfile[],
  userProfile: UserProfile,
  initialData?: Group
}) => {
  const [name, setName] = useState(initialData?.name || '');
  const [missionId, setMissionId] = useState(initialData?.missionId || userProfile.missionId || '');
  const [type, setType] = useState<'grupo' | 'celula' | 'ministério'>(initialData?.type || 'grupo');

  useEffect(() => {
    if (!missionId && missions.length > 0 && ['admin', 'regional_coordinator'].includes(userProfile.role)) {
      setMissionId(missions[0].id);
    }
  }, [missions, missionId, userProfile.role]);

  const [leaderId, setLeaderId] = useState(initialData?.leaderId || userProfile.uid);
  const [leaderRole, setLeaderRole] = useState(initialData?.leaderRole || (initialData?.type === 'celula' ? 'Formador Comunitário' : (initialData?.type === 'ministério' ? 'Coordenador de Ministério' : 'Pastor')));

  const leaderOptions = type === 'grupo' 
    ? ['Pastor', 'Núcleo'] 
    : type === 'celula'
      ? ['Formador Comunitário', 'Formador Assistente']
      : ['Coordenador de Ministério', 'Núcleo'];

  // Filter users by mission if selected
  const filteredUsers = missionId 
    ? users.filter(u => u.missionId === missionId || u.role === 'admin')
    : users;

  return (
    <Modal
      open
      onClose={onClose}
      title={initialData ? 'Editar Grupo' : 'Novo Grupo / Célula'}
      footer={
        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            if (name && missionId && leaderId && leaderRole) {
              onSave(name, missionId, type, leaderId, leaderRole);
              onClose();
            }
          }}
          confirmLabel={initialData ? 'Salvar' : 'Criar'}
          disabled={!name || !missionId || !leaderId || !leaderRole}
        />
      }
    >
        <div className="space-y-6">
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Nome</label>
            <div className="flex gap-4">
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="flex-1 px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                placeholder="Ex: Shalom"
              />
              {initialData && (
                <div className="bg-gray-50 px-4 py-3 rounded-xl border border-gray-100 min-w-[100px] text-center">
                  <p className="text-[10px] text-gray-400 font-bold uppercase mb-0.5">Código</p>
                  <p className="font-mono font-black text-indigo-600">#{initialData.joinCode}</p>
                </div>
              )}
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Tipo</label>
            <div className="flex gap-2">
              <button 
                onClick={() => {
                  setType('grupo');
                  setLeaderRole('Pastor');
                }}
                className={`flex-1 py-2 rounded-xl font-bold text-sm transition-all ${type === 'grupo' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
              >
                Grupo
              </button>
              <button 
                onClick={() => {
                  setType('celula');
                  setLeaderRole('Formador Comunitário');
                }}
                className={`flex-1 py-2 rounded-xl font-bold text-sm transition-all ${type === 'celula' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
              >
                Célula
              </button>
              <button 
                onClick={() => {
                  setType('ministério');
                  setLeaderRole('Coordenador de Ministério');
                }}
                className={`flex-1 py-2 rounded-xl font-bold text-sm transition-all ${type === 'ministério' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
              >
                Ministério
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Responsável</label>
            <select 
              value={leaderId}
              onChange={(e) => setLeaderId(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
            >
              <option value="">Selecionar Responsável</option>
              {filteredUsers.map(u => (
                <option key={u.uid} value={u.uid}>{u.displayName || u.email}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Papel do Responsável</label>
            <div className="flex flex-wrap gap-2">
              {leaderOptions.map(role => (
                <button
                  key={role}
                  onClick={() => setLeaderRole(role)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${leaderRole === role ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>

          {['admin', 'regional_coordinator'].includes(userProfile.role) && (
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Missão (Obrigatório)</label>
              <select 
                required
                value={missionId}
                onChange={(e) => setMissionId(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              >
                <option value="">Selecionar Missão</option>
                {missions.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>
    </Modal>
  );
};

const AddMeetingModal = ({ onClose, onSave, initialData, groups = [], missions = [], isAdmin, userProfile, users = [] }: { 
  onClose: () => void, 
  onSave: (data: any) => void,
  initialData?: Meeting,
  groups?: Group[],
  missions?: Mission[],
  isAdmin?: boolean,
  userProfile?: UserProfile,
  users?: UserProfile[]
}) => {
  const [formData, setFormData] = useState({ 
    theme: initialData?.theme || '', 
    type: initialData?.type || 'formação',
    date: initialData?.date ? format(safeToDate(initialData.date)!, "yyyy-MM-dd'T'HH:mm") : '', 
    preacher: initialData?.preacher || '', 
    preacherId: initialData?.preacherId || '',
    description: initialData?.description || '',
    missionId: initialData?.missionId || userProfile?.missionId || '',
    groupId: initialData?.groupId || '',
    links: Array.isArray(initialData?.links) ? initialData.links : [],
    videoUrls: Array.isArray(initialData?.videoUrls) ? initialData.videoUrls : []
  });

  const accessibleMissions = (missions || []).filter(m => {
    if (isAdmin || userProfile?.role === 'regional_coordinator') return true;
    return m.id === userProfile?.missionId;
  });

  const filteredGroups = (groups || []).filter(g => g.missionId === formData.missionId);

  const availableTypes: MeetingType[] = formData.groupId 
    ? ['formação', 'oração', 'assembleia', 'convivência/lazer']
    : ['assembleia', 'convivência/lazer'];

  useEffect(() => {
    if (!formData.groupId && !['assembleia', 'convivência/lazer'].includes(formData.type)) {
      setFormData(prev => ({ ...prev, type: 'assembleia' }));
    }
  }, [formData.groupId, formData.type]);
  const [newLink, setNewLink] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) { // 50MB limit for demo
      setError("O arquivo é muito grande. Limite de 50MB.");
      return;
    }

    setIsUploading(true);
    try {
      const fileName = `${Date.now()}_${file.name}`;
      const { error: uploadError } = await supabase.storage
        .from('medias')
        .upload(`meetings/${fileName}`, file);
      
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('medias')
        .getPublicUrl(`meetings/${fileName}`);

      setFormData(prev => ({
        ...prev,
        videoUrls: [...prev.videoUrls, publicUrl]
      }));
    } catch (err) {
      console.error("Upload error:", err);
      setError("Falha ao fazer upload do arquivo.");
    } finally {
      setIsUploading(false);
    }
  };

  const addLink = () => {
    if (!newLink) return;
    if (!newLink.startsWith('http')) {
      setError("O link deve começar com http:// ou https://");
      return;
    }
    setFormData(prev => ({
      ...prev,
      links: [...prev.links, newLink]
    }));
    setNewLink('');
    setError(null);
  };

  const removeLink = (idx: number) => {
    setFormData(prev => ({
      ...prev,
      links: prev.links.filter((_, i) => i !== idx)
    }));
  };

  const removeVideo = (idx: number) => {
    setFormData(prev => ({
      ...prev,
      videoUrls: prev.videoUrls.filter((_, i) => i !== idx)
    }));
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={initialData ? 'Editar Encontro' : 'Novo Encontro'}
      size="lg"
      footer={
        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            if (!formData.theme || !formData.date) {
              setError("Por favor, preencha o tema e a data.");
              return;
            }
            onSave({
              ...formData,
              date: new Date(formData.date)
            });
          }}
          confirmLabel="Salvar"
        />
      }
    >
        
        {error && (
          <div className="mb-2 p-2 bg-red-50 text-red-600 rounded-lg text-[10px] font-medium border border-red-100">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
          <div className="space-y-0.5">
            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0">Missão</label>
              <select 
                className="w-full px-2 py-1 rounded-lg border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-[11px]"
                value={formData.missionId || ''}
                onChange={e => setFormData({ ...formData, missionId: e.target.value, groupId: '' })}
              >
                <option value="">Selecione uma missão</option>
                {accessibleMissions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0">Grupo / Célula (Opcional)</label>
              <select 
                className="w-full px-2 py-1 rounded-lg border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-[11px]"
                value={formData.groupId || ''}
                onChange={e => setFormData({ ...formData, groupId: e.target.value })}
                disabled={!formData.missionId}
              >
                <option value="">Evento de Missão (Sem Grupo)</option>
                {filteredGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0.5">Tipo de Evento</label>
              <div className="flex flex-wrap gap-1">
                {availableTypes.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, type: t }))}
                    className={`px-1.5 py-0.5 rounded-full text-[8px] font-bold uppercase tracking-wider transition-all border ${
                      formData.type === t 
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' 
                        : 'bg-gray-50 text-gray-400 border-gray-100 hover:bg-gray-100'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0">Tema</label>
              <input 
                type="text" 
                className="w-full px-2 py-1 rounded-lg border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-[11px]"
                value={formData.theme || ''}
                onChange={e => setFormData({ ...formData, theme: e.target.value })}
                placeholder="Tema do encontro"
              />
            </div>
            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0">Data e Hora</label>
              <input 
                type="datetime-local" 
                className="w-full px-2 py-1 rounded-lg border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-[11px]"
                value={formData.date || ''}
                onChange={e => setFormData({ ...formData, date: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0">Pregador / Responsável</label>
              <div className="space-y-1">
                <select 
                  className="w-full px-2 py-1 rounded-lg border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-[11px]"
                  value={formData.preacherId || ''}
                  onChange={e => {
                    const uid = e.target.value;
                    const u = users.find(user => user.uid === uid);
                    setFormData({ 
                      ...formData, 
                      preacherId: uid, 
                      preacher: u ? u.displayName || '' : formData.preacher 
                    });
                  }}
                >
                  <option value="">Marcar Usuário (Opcional)</option>
                  {users.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '')).map(u => (
                    <option key={u.uid} value={u.uid}>{u.displayName}</option>
                  ))}
                </select>
                <input 
                  type="text" 
                  className="w-full px-2 py-1 rounded-lg border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-[11px]"
                  value={formData.preacher || ''}
                  onChange={e => setFormData({ ...formData, preacher: e.target.value })}
                  placeholder="Nome do pregador (caso não seja usuário)"
                />
              </div>
            </div>

            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0">Links</label>
              <div className="flex gap-1 mb-0.5">
                <input 
                  type="url" 
                  className="flex-1 px-2 py-1 rounded-lg border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-[11px]"
                  value={newLink || ''}
                  onChange={e => setNewLink(e.target.value)}
                  placeholder="https://..."
                />
                <button 
                  onClick={addLink}
                  className="p-1 bg-indigo-50 text-indigo-600 rounded-lg hover:bg-indigo-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {formData.links.map((link, idx) => (
                  <div key={idx} className="flex items-center gap-1 px-1.5 py-0.5 bg-indigo-50 text-indigo-600 rounded-md text-[9px] font-bold">
                    <span className="truncate max-w-[80px]">{link}</span>
                    <button onClick={() => removeLink(idx)}><XCircle className="w-2.5 h-2.5" /></button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-0">Arquivos</label>
              <div className="relative">
                <input 
                  type="file" 
                  accept="video/*,application/pdf"
                  onChange={handleFileUpload}
                  className="hidden"
                  id="file-upload"
                  disabled={isUploading}
                />
                <label 
                  htmlFor="file-upload"
                  className={`w-full px-2 py-1 rounded-lg border border-dashed border-gray-200 flex items-center justify-center gap-1 cursor-pointer hover:border-indigo-400 hover:bg-indigo-50 transition-all ${isUploading ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  {isUploading ? (
                    <div className="w-3 h-3 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Upload className="w-3 h-3 text-gray-400" />
                  )}
                  <span className="text-[10px] font-medium text-gray-500">
                    {isUploading ? 'Enviando...' : 'Carregar'}
                  </span>
                </label>
              </div>
              <div className="mt-1 space-y-1">
                {formData.videoUrls.map((url, idx) => (
                  <div key={idx} className="flex items-center justify-between p-1 bg-gray-50 rounded-lg border border-gray-100">
                    <div className="flex items-center gap-1 overflow-hidden">
                      <Video className="w-3 h-3 text-indigo-600 flex-shrink-0" />
                      <span className="text-[9px] text-gray-600 truncate">Arquivo {idx + 1}</span>
                    </div>
                    <button onClick={() => removeVideo(idx)} className="text-red-500 hover:bg-red-50 p-0.5 rounded-md">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col">
            <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-2">Descrição</label>
            <div className="flex-1 bg-white rounded-lg overflow-hidden border border-gray-100">
              <ReactQuill 
                theme="snow" 
                value={formData.description || ''} 
                onChange={val => setFormData({ ...formData, description: val })}
                className="h-[250px] mb-12"
                placeholder="Escreva aqui os detalhes do encontro..."
                modules={{
                  toolbar: [
                    [{ 'header': [1, 2, false] }],
                    ['bold', 'italic', 'underline'],
                    [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                    ['link', 'clean']
                  ],
                }}
              />
            </div>
          </div>
        </div>

    </Modal>
  );
};

const AddCommunionModal = ({ members, onClose, onSave, initialData }: { 
  members: Member[], 
  onClose: () => void, 
  onSave: (data: any) => void,
  initialData?: Communion
}) => {
  const [formData, setFormData] = useState({ 
    memberId: initialData?.memberId || '', 
    type: 'comunhão de bens' as const, 
    description: initialData?.description || '',
    month: initialData?.month || format(new Date(), 'yyyy-MM')
  });
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal
      open
      onClose={onClose}
      title={initialData ? 'Editar Partilha' : 'Nova Partilha'}
      footer={
        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            if (!formData.memberId) {
              setError("Por favor, selecione um membro.");
              return;
            }
            if (!formData.month) {
              setError("Por favor, selecione o mês de referência.");
              return;
            }
            onSave({ ...formData, date: initialData?.date || new Date() });
          }}
          confirmLabel="Salvar"
        />
      }
    >

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-xl text-sm font-medium border border-red-100">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1">Membro</label>
            <select 
              className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.memberId}
              onChange={e => setFormData({ ...formData, memberId: e.target.value })}
            >
              <option value="">Selecione um membro</option>
              {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1">Mês de Referência</label>
            <input 
              type="month" 
              className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.month}
              onChange={e => setFormData({ ...formData, month: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1">Tipo</label>
            <input 
              type="text" 
              readOnly
              className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-100 text-gray-500 outline-none transition-all"
              value="Comunhão de Bens"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1">Descrição</label>
            <input 
              type="text" 
              className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.description}
              onChange={e => setFormData({ ...formData, description: e.target.value })}
              placeholder="Observação opcional"
            />
          </div>
        </div>
    </Modal>
  );
};

// --- Auth & Group Selection Views ---

const LoginView = ({ onEmailLogin, onSwitchToRegister, isLoggingIn, onMagicLink, onGoogleLogin }: { onGoogleLogin?: () => void, onEmailLogin: (email: string, pass: string, isReg: boolean) => void, onSwitchToRegister: () => void, isLoggingIn?: boolean, onMagicLink: (email: string) => void }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-white p-8 rounded-[2.5rem] shadow-2xl max-w-md w-full border border-gray-100 relative overflow-hidden"
      >
        <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500" />
        
        <div className="text-center mb-10">
          <div className="flex justify-center mb-6">
            <BrandLogo size={168} />
          </div>
          <h1 className="sr-only">WOP Sh — Way of Peace</h1>
          <p className="text-gray-500 mt-2 font-medium">Gestão Ministerial Profissional</p>
        </div>

        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest ml-1">E-mail</label>
            <div className="relative group">
              <input 
                type="email" 
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-12 pr-4 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold disabled:opacity-50"
                placeholder="seu@email.com"
                disabled={isLoggingIn}
              />
              <Users className="w-5 h-5 text-gray-400 absolute left-4 top-1/2 -translate-y-1/2 group-focus-within:text-indigo-500 transition-colors" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between ml-1">
              <label className="block text-xs font-black text-gray-400 uppercase tracking-widest">Senha</label>
              <button 
                onClick={() => onMagicLink(email)}
                disabled={!email || isLoggingIn}
                className="text-[10px] font-black text-indigo-600 uppercase tracking-widest hover:underline disabled:opacity-0 transition-all font-bold"
              >
                Esqueci a senha
              </button>
            </div>
            <div className="relative group">
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-12 pr-4 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold disabled:opacity-50"
                placeholder="••••••••"
                disabled={isLoggingIn}
              />
              <Key className="w-5 h-5 text-gray-400 absolute left-4 top-1/2 -translate-y-1/2 group-focus-within:text-indigo-500 transition-colors" />
            </div>
          </div>

          <div className="space-y-3">
            <button 
              onClick={() => onEmailLogin(email, password, false)}
              className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-sm hover:bg-indigo-700 active:scale-95 transition-all shadow-xl shadow-indigo-100 disabled:opacity-50 flex items-center justify-center gap-2"
              disabled={!email || !password || isLoggingIn}
            >
              {isLoggingIn ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Carregando...
                </>
              ) : 'Entrar no sistema'}
            </button>

            <div className="relative py-2">
              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-gray-100"></div></div>
              <div className="relative flex justify-center text-[10px] uppercase font-bold tracking-widest"><span className="bg-white px-2 text-gray-300 font-bold">Ou use acesso rápido</span></div>
            </div>

            <button 
              onClick={() => onMagicLink(email)}
              type="button"
              className="w-full bg-white border-2 border-indigo-50 text-indigo-600 py-3 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-indigo-50 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 font-bold"
              disabled={!email || isLoggingIn}
            >
              Receber link por e-mail
            </button>

            {onGoogleLogin && <GoogleLogin onClick={onGoogleLogin} disabled={isLoggingIn} />}
          </div>

          <div className="text-center pt-6 space-y-4">
            <p className="text-xs font-medium text-gray-400 font-bold">Ainda não tem conta no Way of peace?</p>
            <button 
              onClick={onSwitchToRegister}
              className="w-full py-4 rounded-2xl border-2 border-dashed border-gray-200 text-gray-400 font-black uppercase tracking-widest text-xs hover:border-indigo-200 hover:text-indigo-600 transition-all font-bold"
            >
              Criar nova conta ministerial
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

const RegisterView = ({ onEmailLogin, onSwitchToLogin, isLoggingIn }: { onEmailLogin: (email: string, pass: string, isReg: boolean, name: string) => void, onSwitchToLogin: () => void, isLoggingIn?: boolean }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');

  return (
    <div className="min-h-screen bg-indigo-600 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white p-8 rounded-[2.5rem] shadow-2xl max-w-md w-full relative overflow-hidden"
      >
        <div className="text-center mb-8">
          <h1 className="text-3xl font-black text-indigo-600 tracking-tighter">Novo Cadastro</h1>
          <p className="text-gray-500 mt-2 font-medium italic">Seja muito bem-vindo.</p>
        </div>

        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest ml-1">Seu Nome Completo</label>
            <input 
              type="text" 
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-5 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold disabled:opacity-50"
              placeholder="Digite seu nome"
              disabled={isLoggingIn}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest ml-1">E-mail</label>
            <input 
              type="email" 
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-5 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold disabled:opacity-50"
              placeholder="seu@email.com"
              disabled={isLoggingIn}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest ml-1">Crie sua Senha</label>
            <input 
              type="password" 
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-5 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold disabled:opacity-50"
              placeholder="••••••••"
              disabled={isLoggingIn}
            />
          </div>

          <button 
            onClick={() => onEmailLogin(email, password, true, name)}
            className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-sm hover:bg-indigo-700 active:scale-95 transition-all shadow-xl shadow-indigo-100 disabled:opacity-50 flex items-center justify-center gap-2"
            disabled={!email || !password || !name || isLoggingIn}
          >
            {isLoggingIn ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Carregando...
              </>
            ) : 'Cadastrar agora'}
          </button>

          <button 
            onClick={onSwitchToLogin}
            className="w-full text-indigo-600 font-black text-xs uppercase tracking-widest pt-4 hover:underline disabled:opacity-50"
            disabled={isLoggingIn}
          >
            Já tenho conta, voltar ao login
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const AccessCodesView = ({ codes, missions, groups, onAdd, onDelete, isAdmin }: { 
  codes: AccessCode[], 
  missions: Mission[],
  groups: Group[],
  onAdd: () => void, 
  onDelete: (id: string) => void,
  isAdmin: boolean
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredCodes = codes.filter(c => {
    const missionName = missions.find(m => m.id === c.missionId)?.name || '';
    const groupName = groups.find(g => g.id === c.groupId)?.name || '';
    const searchStr = `${c.code} ${c.role} ${missionName} ${groupName} ${c.regional || ''}`.toLowerCase();
    return searchStr.includes(searchTerm.toLowerCase());
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <header>
          <h2 className="text-3xl font-black text-gray-900 tracking-tighter">Códigos de Acesso</h2>
          <p className="text-gray-500 font-medium">Gerencie os convites para novos membros e líderes.</p>
        </header>
        <div className="flex items-center gap-4">
          <div className="relative group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-indigo-600 transition-colors" />
            <input 
              type="text"
              placeholder="Buscar códigos..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-12 pr-6 py-3 bg-white border border-gray-100 rounded-2xl font-bold text-sm focus:ring-4 focus:ring-indigo-500/10 outline-none shadow-sm transition-all w-64"
            />
          </div>
          {isAdmin && (
            <button 
              onClick={onAdd} 
              className="w-12 h-12 bg-indigo-600 text-white rounded-2xl flex items-center justify-center hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100"
              title="Novo Código"
            >
              <Plus className="w-6 h-6" />
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-[3.5rem] shadow-sm border border-gray-100 overflow-hidden relative group">
        <div className="absolute top-0 right-0 w-64 h-64 -mr-32 -mt-32 bg-indigo-600/5 rounded-full blur-3xl" />
        <div className="overflow-x-auto relative z-10">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50/50 border-b border-gray-100">
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Código</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Função</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Missão / Regional</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Grupo / Ministério</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Usos</th>
                <th className="px-10 py-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {filteredCodes.map((c, idx) => (
                <tr key={c.id} className="hover:bg-gray-50/50 transition-colors group/row">
                  <td className="px-10 py-6">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center font-black text-sm">
                        #
                      </div>
                      <span className="font-mono font-black text-gray-900 tracking-widest">{c.code}</span>
                    </div>
                  </td>
                  <td className="px-10 py-6">
                    <span className="px-3 py-1 bg-gray-100 text-gray-600 rounded-lg text-[10px] font-black uppercase tracking-widest">
                      {c.role}
                    </span>
                  </td>
                  <td className="px-10 py-6">
                    <span className="text-sm font-bold text-gray-600">
                      {c.regional || missions.find(m => m.id === c.missionId)?.name || '-'}
                    </span>
                  </td>
                  <td className="px-10 py-6">
                    <span className="text-sm font-bold text-gray-600">
                      {groups.find(g => g.id === c.groupId)?.name || '-'}
                    </span>
                  </td>
                  <td className="px-10 py-6">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-green-50 text-green-600 rounded-lg flex items-center justify-center text-xs font-black">
                        {c.usedBy?.length || 0}
                      </div>
                      <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">utilizados</span>
                    </div>
                  </td>
                  <td className="px-10 py-6">
                    <div className="flex justify-center">
                      {isAdmin && (
                        <button 
                          onClick={() => onDelete(c.id)} 
                          className="p-3 bg-red-50 text-red-600 rounded-2xl hover:bg-red-100 transition-all opacity-0 group-hover/row:opacity-100"
                          title="Excluir Código"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const AddAccessCodeModal = ({ onClose, onSave, missions, groups, userProfile }: { 
  onClose: () => void, 
  onSave: (data: any) => void,
  missions: Mission[],
  groups: Group[],
  userProfile: UserProfile | null
}) => {
  const getAllowedRoles = (role: UserRole): UserRole[] => {
    switch (role) {
      case 'admin':
        return ['regional_coordinator', 'coordinator', 'ministry_coordinator', 'pastor', 'nucleo', 'formador', 'member'];
      case 'regional_coordinator':
        return ['coordinator', 'ministry_coordinator', 'pastor', 'nucleo', 'formador', 'member'];
      case 'coordinator':
        return ['ministry_coordinator', 'pastor', 'nucleo', 'formador', 'member'];
      case 'ministry_coordinator':
        return ['nucleo', 'member'];
      case 'pastor':
      case 'formador':
      case 'nucleo':
        return ['member'];
      default:
        return [];
    }
  };

  const allowedRoles = userProfile ? getAllowedRoles(userProfile.role) : [];

  const [formData, setFormData] = useState({
    role: (allowedRoles[0] || 'member') as UserRole,
    missionId: userProfile?.role !== 'admin' ? userProfile?.missionId || '' : '',
    groupId: userProfile?.role !== 'admin' && ['pastor', 'formador', 'ministry_coordinator', 'nucleo'].includes(userProfile?.role || '') ? userProfile?.groupId || '' : '',
    regional: userProfile?.role === 'regional_coordinator' ? userProfile?.regional || '' : '',
    maxUses: 1
  });

  const existingRegionals = Array.from(new Set(missions.map(m => m.regional).filter(Boolean)));

  const generateCode = () => {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Novo Código"
      footer={
        <ModalActions
          onCancel={onClose}
          onConfirm={() => onSave({
            ...formData,
            code: generateCode(),
            createdAt: new Date(),
            usedBy: []
          })}
          confirmLabel="Gerar Código"
        />
      }
    >
        <div className="space-y-6">
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Cargo / Qualidade</label>
            <select 
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
              value={formData.role}
              onChange={(e) => setFormData({ ...formData, role: e.target.value as UserRole })}
            >
              {allowedRoles.includes('regional_coordinator') && <option value="regional_coordinator">Coordenador Regional</option>}
              {allowedRoles.includes('coordinator') && <option value="coordinator">Coordenador de Missão</option>}
              {allowedRoles.includes('ministry_coordinator') && <option value="ministry_coordinator">Coordenador de Ministério</option>}
              {allowedRoles.includes('member') && <option value="member">Membro</option>}
            </select>
          </div>

          {formData.role === 'regional_coordinator' ? (
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Regional Vinculada</label>
              <select 
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                value={formData.regional}
                onChange={(e) => setFormData({ ...formData, regional: e.target.value })}
              >
                <option value="">Selecione uma Regional</option>
                {existingRegionals.map(r => <option key={r} value={r!}>{r}</option>)}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Missão Vinculada</label>
                <select 
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  value={formData.missionId}
                  onChange={(e) => setFormData({ ...formData, missionId: e.target.value })}
                  disabled={userProfile?.role !== 'admin' && !!userProfile?.missionId}
                >
                  {userProfile?.role === 'admin' && <option value="">Nenhuma (Geral)</option>}
                  {missions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">
                  {formData.role === 'ministry_coordinator' ? 'Ministério Vinculado' : 'Grupo / Célula / Ministério'}
                </label>
                <select 
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  value={formData.groupId}
                  onChange={(e) => setFormData({ ...formData, groupId: e.target.value })}
                  disabled={userProfile?.role !== 'admin' && !!userProfile?.groupId}
                >
                  <option value="">Nenhum</option>
                  {groups
                    .filter(g => !formData.missionId || g.missionId === formData.missionId)
                    .filter(g => {
                      if (formData.role === 'ministry_coordinator') return g.type === 'ministério';
                      return true;
                    })
                    .map(g => (
                      <option key={g.id} value={g.id}>{g.name} ({g.type})</option>
                    ))}
                </select>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Limite de Usos</label>
            <input 
              type="number" 
              min="1"
              value={formData.maxUses || ''}
              onChange={(e) => {
                const val = e.target.value === '' ? 0 : parseInt(e.target.value);
                setFormData({ ...formData, maxUses: isNaN(val) ? 0 : val });
              }}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
            />
          </div>
        </div>
    </Modal>
  );
};

const CompleteProfileView = ({ userProfile, onSave, isSaving, missions, onLogout }: { 
  userProfile: UserProfile, 
  onSave: (data: any) => void, 
  isSaving: boolean,
  missions: Mission[],
  onLogout: () => void
}) => {
  const [formData, setFormData] = useState({
    displayName: userProfile.displayName || '',
    birthDate: userProfile.birthDate ? formatDateToDb(userProfile.birthDate) : null,
    photoURL: userProfile.photoURL || '',
    phone: userProfile.phone || '',
    missionId: userProfile.missionId || '',
    status: userProfile.status || 'frequente' as MemberStatus,
    memberType: userProfile.memberType || 'obra' as MemberType,
    instagram: userProfile.instagram || '',
    formativeLevel: userProfile.formativeLevel || 'P1' as FormativeLevel
  });

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 512000) {
        alert("A imagem deve ter menos de 500KB.");
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData(prev => ({ ...prev, photoURL: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const isComplete = !!formData.displayName;

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4 py-12">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white p-8 rounded-[2.5rem] shadow-xl max-w-md w-full border border-gray-100 overflow-y-auto max-h-[90vh]"
      >
        <div className="text-center mb-8">
          <div className="relative inline-block mx-auto mb-4">
            <div className="w-24 h-24 bg-indigo-50 rounded-3xl flex items-center justify-center mx-auto border-2 border-indigo-100 overflow-hidden shadow-inner group">
              {formData.photoURL ? (
                <img src={formData.photoURL} alt="Preview" className="w-full h-full object-cover" />
              ) : (
                <LucideUser className="w-12 h-12 text-indigo-600" />
              )}
            </div>
            <label className="absolute -bottom-2 -right-2 bg-indigo-600 text-white p-2.5 rounded-2xl cursor-pointer shadow-lg hover:bg-indigo-700 transition-all border-4 border-white">
              <Camera className="w-4 h-4" />
              <input 
                type="file" 
                className="hidden" 
                accept="image/*"
                onChange={handlePhotoChange}
              />
            </label>
          </div>
          <h2 className="text-2xl font-black text-gray-900 tracking-tighter">Complete seu Cadastro</h2>
          <p className="text-gray-500 font-medium mt-2">Precisamos de algumas informações para começar sua jornada.</p>
        </div>

        <div className="space-y-5">
          <div>
            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Nome Completo</label>
            <input 
              type="text"
              value={formData.displayName || ''}
              onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
              className="w-full px-5 py-4 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold text-gray-900"
              placeholder="Como quer ser chamado?"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Nascimento</label>
              <input 
                type="date"
                value={formData.birthDate}
                onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
                className="w-full px-5 py-4 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold text-gray-900"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">WhatsApp</label>
              <input 
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-5 py-4 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold text-gray-900"
                placeholder="(00) 00000-0000"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Sua Missão</label>
            <select 
              value={formData.missionId}
              onChange={(e) => setFormData({ ...formData, missionId: e.target.value })}
              className="w-full px-5 py-4 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold text-gray-900 bg-white"
            >
              <option value="">Selecione sua Missão</option>
              {missions.map(m => (
                <option key={m.id} value={m.id}>{m.name} ({m.regional})</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Tipo de Membro</label>
              <select 
                value={formData.memberType}
                onChange={(e) => {
                  const newType = e.target.value as MemberType;
                  let newLevel = formData.formativeLevel;
                  if (newType === 'CAL' && !FORMATIVE_LEVELS_CAL.includes(newLevel || '')) newLevel = 'P1';
                  else if (newType === 'CV' && !FORMATIVE_LEVELS_CV.includes(newLevel || '')) newLevel = 'D1';
                  setFormData({ ...formData, memberType: newType, formativeLevel: newLevel });
                }}
                className="w-full px-5 py-4 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold text-gray-900 bg-white shadow-sm"
              >
                <option value="obra">Obra</option>
                <option value="CV">CV</option>
                <option value="CAL">Cal</option>
              </select>
            </div>
            {(formData.memberType === 'CAL' || formData.memberType === 'obra' || formData.memberType === 'CV') && (
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Nível Formativo</label>
                <select 
                  value={formData.formativeLevel || ''}
                  onChange={(e) => setFormData({ ...formData, formativeLevel: e.target.value as FormativeLevel })}
                  className="w-full px-5 py-4 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold text-gray-900 bg-white shadow-sm"
                >
                  <option value="">Selecione o nível</option>
                  {(formData.memberType === 'CV' ? FORMATIVE_LEVELS_CV : FORMATIVE_LEVELS_CAL).map(level => (
                    <option key={level} value={level}>{level}</option>
                  ))}
                  {formData.memberType === 'obra' && FORMATIVE_LEVELS_CV.map(level => (
                    <option key={level} value={level}>{level}</option>
                  ))}
                </select>
              </div>
            )}
            {formData.memberType === 'obra' && (
              <div>
                 <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">Status</label>
                 <select 
                  value={formData.status}
                  className="w-full px-5 py-4 rounded-2xl border border-gray-100 bg-gray-50 text-gray-400 outline-none transition-all font-bold cursor-not-allowed"
                  disabled
                >
                  <option value="frequente">Frequente</option>
                </select>
              </div>
            )}
          </div>

          <button 
            onClick={() => onSave(formData)}
            disabled={!isComplete || isSaving}
            className="w-full mt-8 bg-indigo-600 text-white py-5 rounded-2xl font-black uppercase tracking-[0.2em] text-xs shadow-xl shadow-indigo-100 hover:bg-indigo-700 disabled:opacity-50 disabled:grayscale transition-all flex items-center justify-center gap-3"
          >
            {isSaving ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Salvando...
              </>
            ) : (
              <>
                Confirmar e Entrar
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <button 
            onClick={onLogout}
            className="w-full mt-4 text-xs text-gray-400 hover:text-red-500 font-bold transition-colors py-2 uppercase tracking-widest text-center"
          >
            Sair e tentar outro e-mail
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const GroupSelectionView = ({ onCreate, onJoin, role, missions, userProfile, isLoggingIn, onLogout }: { 
  onCreate: (name: string, missionId: string, regional: string, type: 'grupo' | 'celula' | 'ministério', leaderId?: string, leaderRole?: string) => void, 
  onJoin: (code: string) => void, 
  role: UserRole,
  missions: Mission[],
  userProfile: UserProfile,
  isLoggingIn: boolean,
  onLogout: () => void
}) => {
  const [mode, setMode] = useState<'select' | 'create' | 'join'>('select');
  const [input, setInput] = useState('');
  const [groupType, setGroupType] = useState<'grupo' | 'celula'>('grupo');
  const [selectedMissionId, setSelectedMissionId] = useState(userProfile.missionId || '');
  const canCreate = role === 'admin' || role === 'coordinator' || role === 'regional_coordinator';

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-white p-8 rounded-3xl shadow-xl max-w-md w-full border border-gray-100"
      >
        {mode === 'select' && (
          <div className="space-y-6">
            <div className="text-center">
              <h2 className="text-2xl font-bold text-gray-900">Quase lá!</h2>
              <p className="text-gray-500 mt-2">Você precisa estar em um grupo para continuar.</p>
            </div>
            <div className="grid gap-4">
              {canCreate && (
                <button 
                  onClick={() => setMode('create')}
                  className="p-6 border-2 border-indigo-100 rounded-2xl text-left hover:border-indigo-600 hover:bg-indigo-50 transition-all group"
                >
                  <h3 className="font-bold text-gray-900 group-hover:text-indigo-600">Criar Novo Grupo</h3>
                  <p className="text-sm text-gray-500">Seja o líder e convide outros membros.</p>
                </button>
              )}
              <button 
                onClick={() => setMode('join')}
                className="p-6 border-2 border-indigo-100 rounded-2xl text-left hover:border-indigo-600 hover:bg-indigo-50 transition-all group"
              >
                <h3 className="font-bold text-gray-900 group-hover:text-indigo-600">Entrar em um Grupo</h3>
                <p className="text-sm text-gray-500">Use um código de convite recebido.</p>
              </button>
              {!canCreate && (
                <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100">
                  <p className="text-xs text-amber-700 text-center">
                    Apenas coordenadores autorizados podem criar novos grupos. 
                    Se você for um coordenador, entre em contato com o administrador.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {(mode === 'create' || mode === 'join') && (
          <div className="space-y-6">
            <button onClick={() => setMode('select')} className="text-indigo-600 font-bold text-sm flex items-center gap-1">
              <Plus className="w-4 h-4 rotate-45" /> Voltar
            </button>
            <div className="text-center">
              <h2 className="text-2xl font-bold text-gray-900">
                {mode === 'create' ? 'Novo Grupo' : 'Código de Acesso'}
              </h2>
              <p className="text-gray-500 mt-2">
                {mode === 'create' ? 'Preencha os detalhes do grupo.' : 'Insira o código recebido.'}
              </p>
            </div>

            {mode === 'join' && checkIsAdminEmail(userProfile.email) && (
              <button 
                onClick={() => {
                  supabase.from('profiles').update({ role: 'admin' }).eq('id', userProfile.uid).then(() => {
                    window.location.reload();
                  });
                }}
                className="w-full bg-blue-50 text-blue-600 py-3 rounded-xl font-bold text-sm border-2 border-dashed border-blue-200 hover:bg-blue-100 transition-all flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" /> Entrar Direto (Modo Admin)
              </button>
            )}

            {mode === 'create' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1">Missão</label>
                  <select 
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                    value={selectedMissionId}
                    onChange={(e) => setSelectedMissionId(e.target.value)}
                    disabled={role === 'coordinator'}
                  >
                    <option value="">Selecione a Missão</option>
                    {missions
                      .filter(m => role === 'admin' || !userProfile.missionId || m.id === userProfile.missionId)
                      .map(m => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1">Nome do Grupo / Célula</label>
                  <input 
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                    placeholder="Ex: Shalom"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1">Tipo</label>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => setGroupType('grupo')}
                      className={`flex-1 py-2 rounded-xl font-bold text-sm transition-all ${groupType === 'grupo' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                    >
                      Grupo de Oração
                    </button>
                    <button 
                      onClick={() => setGroupType('celula')}
                      className={`flex-1 py-2 rounded-xl font-bold text-sm transition-all ${groupType === 'celula' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                    >
                      Célula
                    </button>
                  </div>
                </div>
              </div>
            )}

            {mode === 'join' && (
              <input 
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value.toUpperCase())}
                className="w-full px-4 py-4 text-center text-2xl font-bold tracking-widest rounded-xl border-2 border-gray-100 focus:border-indigo-600 focus:ring-0 transition-all"
                placeholder="ABCD-EFGH"
              />
            )}

            <button 
              disabled={!input || (mode === 'create' && !selectedMissionId) || isLoggingIn}
              onClick={() => {
                if (mode === 'create') {
                  if (!input || !selectedMissionId) return;
                  const mission = missions.find(m => m.id === selectedMissionId);
                  onCreate(input, selectedMissionId, mission?.regional || '', groupType);
                } else {
                  onJoin(input);
                }
              }}
              className="w-full bg-indigo-600 text-white py-4 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isLoggingIn ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  Processando...
                </>
              ) : 'Confirmar'}
            </button>

            <button 
              onClick={onLogout}
              className="w-full mt-4 text-xs text-gray-400 hover:text-red-500 font-bold transition-colors py-2 uppercase tracking-widest text-center"
            >
              Sair e tentar outro e-mail
            </button>
          </div>
        )}
      </motion.div>
    </div>
  );
};

const MissionFormPage = ({ onClose, onSave, initialData, users, missions, isAdmin }: { 
  onClose: () => void, 
  onSave: (data: any) => void,
  initialData?: Mission,
  users: UserProfile[],
  missions: Mission[],
  isAdmin: boolean
}) => {
  const [formData, setFormData] = useState({ 
    name: initialData?.name || '', 
    regional: initialData?.regional || '',
    coordinatorId: initialData?.coordinatorId || ''
  });
  const [error, setError] = useState<string | null>(null);

  const existingRegionals = Array.from(new Set(missions.map(m => m.regional).filter(Boolean)));

  // Ordenar usuários para que coordenadores atuais apareçam primeiro, mas mostrar todos
  const sortedUsers = [...users].sort((a, b) => {
    if (a.role === 'coordinator' && b.role !== 'coordinator') return -1;
    if (a.role !== 'coordinator' && b.role === 'coordinator') return 1;
    return (a.displayName || '').localeCompare(b.displayName || '');
  });

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-10 flex items-center justify-between">
        <div>
          <button 
            onClick={onClose}
            className="flex items-center gap-2 text-indigo-600 font-bold hover:text-indigo-700 transition-colors mb-4 group"
          >
            <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
            Voltar para Missões
          </button>
          <h2 className="text-4xl font-black text-gray-900 tracking-tighter">
            {initialData ? 'Editar Missão' : 'Nova Missão'}
          </h2>
          <p className="text-gray-500 font-medium">Preencha os dados abaixo para {initialData ? 'atualizar' : 'cadastrar'} a unidade territorial.</p>
        </div>
      </div>

      <motion.div 
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="bg-white rounded-[3rem] p-10 shadow-2xl shadow-indigo-100 border border-indigo-50"
      >
        {error && (
          <div className="mb-8 p-4 bg-red-50 text-red-600 rounded-2xl text-sm font-bold border border-red-100 flex items-center gap-3">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            {error}
          </div>
        )}

        <div className="space-y-8">
          <div className="space-y-2">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest ml-1">Nome da Missão</label>
            <input 
              type="text" 
              className="w-full px-6 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold text-lg"
              value={formData.name}
              onChange={e => setFormData({ ...formData, name: e.target.value })}
              placeholder="Ex: Missão São Paulo"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest ml-1">Regional</label>
            <div className="space-y-3">
              <select 
                className="w-full px-6 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold"
                value={existingRegionals.includes(formData.regional) ? formData.regional : (formData.regional ? 'new' : '')}
                onChange={e => {
                  if (e.target.value === 'new') {
                    setFormData({ ...formData, regional: 'Nova Regional' });
                  } else {
                    setFormData({ ...formData, regional: e.target.value });
                  }
                }}
              >
                <option value="">Selecione uma Regional</option>
                {existingRegionals.map(r => (
                  <option key={r} value={r!}>{r}</option>
                ))}
                <option value="new">+ Adicionar Nova Regional...</option>
              </select>
              
              {(formData.regional !== '' && !existingRegionals.includes(formData.regional)) && (
                <input 
                  type="text" 
                  className="w-full px-6 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold"
                  value={formData.regional === 'Nova Regional' ? '' : formData.regional}
                  onChange={e => setFormData({ ...formData, regional: e.target.value })}
                  placeholder="Digite o nome da nova regional"
                  autoFocus
                />
              )}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest ml-1">Coordenador Responsável</label>
            <select 
              disabled={!isAdmin}
              className="w-full px-6 py-4 rounded-2xl border border-gray-100 bg-gray-50 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all font-bold disabled:opacity-50"
              value={formData.coordinatorId}
              onChange={e => setFormData({ ...formData, coordinatorId: e.target.value })}
            >
              <option value="">Nenhum Coordenador Selecionado</option>
              {sortedUsers.map(u => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName || u.email} ({getRoleLabel(u.role)})
                </option>
              ))}
            </select>
            {!isAdmin && (
              <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wide mt-1 ml-1">
                Apenas administradores podem trocar o coordenador da missão.
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-4 mt-12">
          <button 
            onClick={onClose} 
            className="flex-1 py-4 rounded-2xl font-black uppercase tracking-widest text-xs text-gray-400 hover:bg-gray-50 transition-all border border-transparent hover:border-gray-200"
          >
            Cancelar
          </button>
          <button 
            onClick={() => {
              if (!formData.name) {
                setError("Por favor, preencha o nome da missão.");
                return;
              }
              onSave(formData);
            }} 
            className="flex-[2] py-4 bg-indigo-600 text-white rounded-2xl font-black uppercase tracking-widest text-sm hover:bg-indigo-700 transition-all shadow-2xl shadow-indigo-100 flex items-center justify-center gap-3"
          >
            <CheckCircle className="w-5 h-5" />
            Salvar Missão
          </button>
        </div>
      </motion.div>
    </div>
  );
};

// Componente App exportado no topo

