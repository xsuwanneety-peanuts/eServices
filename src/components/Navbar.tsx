import React, { useEffect, useRef, useState } from 'react';
import { DASHBOARD_TAB, DEPARTMENT_TAB, DOCS_TAB, useApp } from '../context/AppContext';
import { useAuth } from './AuthGate';
import { ENV_BADGE, IS_PRODUCTION } from '../lib/env';

import { DepartmentId } from '../types';
import { DeptIcon } from './DeptIcon';
import companyLogo from '../assets/company-logo.png';

import {
  Bell,
  ChevronDown,
  ChevronRight,
  Clock,
  Menu,
  X,
  Home,
  FileText,
  BookOpen,
  Sparkles,
  LogOut,
  Download,
  ShieldCheck,
  GitBranch,
  Contact,
  Building2,
  LayoutDashboard,
} from 'lucide-react';


// System administration tools
const ADMIN_NAV_ITEMS = [
  { tab: 'access_control', name: 'สิทธิ์เข้าถึง', icon: ShieldCheck },
  { tab: 'workflow_builder', name: 'Flow อนุมัติ', icon: GitBranch },
  { tab: 'employee_directory', name: 'Employee Directory', icon: Contact },
];

const DEPT_GROUP_LABEL = 'หน่วยงาน';
const FORMS_GROUP_LABEL = 'เอกสารภายใน';
const ADMIN_GROUP_LABEL = 'การจัดการระบบ';
const HOME_LABEL = 'เมนูของฉัน';
const DASHBOARD_LABEL = 'แดชบอร์ด';
const KB_LABEL = 'Knowledge Base';
const KNOWLEDGE_LABEL = 'Knowledge';
const ASSIST_LABEL = 'Assistance';

// The Knowledge menu: articles, and the assistant that answers from them
const KNOWLEDGE_ITEMS = [
  { tab: 'knowledge_base', name: KB_LABEL, hint: 'บทความและคู่มือของแต่ละหน่วยงาน', icon: BookOpen },
  { tab: DOCS_TAB, name: FORMS_GROUP_LABEL, hint: 'แบบฟอร์มสำหรับส่งคำร้อง', icon: FileText },
  { tab: 'assistance', name: ASSIST_LABEL, hint: 'ถาม AI จากคลังความรู้และเอกสารของคุณ', icon: Sparkles },
];

type OpenMenu = 'org' | 'knowledge' | 'admin' | 'notif' | 'profile' | 'mobile' | null;

interface NavbarProps {
  /** True once the main content has been scrolled, used to show the navbar shadow. */
  scrolled?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({ scrolled = false }) => {
  const {
    currentUser,
    isLinkedAccount,
    setIsEmailSimulatorModalOpen,
    setActiveRequestId,
    canAccessTab,
    myNotifications,
    myStatusUpdates,
    unseenStatusUpdateCount,
    markStatusUpdatesSeen,
    employees,
    menuPermissions,
    workflows,
    requests,
    emailNotifications,
    showToast,
    setSelectedNotificationId,
    markNotificationRead,
    activeTab,
    setActiveTab,
    departments,
    activeDeptFilter,
    setActiveDeptFilter,
    activeArticleId,
    setActiveArticleId,
    isAdminLogin,
    knowledgeArticles,
  } = useApp();

  const { user, signOutUser } = useAuth();

  // Admin backup: everything shared on the server, as one JSON file saved by the browser
  const downloadBackup = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const backup = {
      exportedAt: new Date().toISOString(),
      exportedBy: user.email,
      dataSource: 'deskos-server',
      employees,
      menuPermissions,
      workflows,
      requests,
      notifications: emailNotifications,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `deskos-backup-${stamp}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setOpenMenu(null);
    showToast(`ดาวน์โหลดสำรองข้อมูลแล้ว (พนักงาน ${employees.length} คน, คำร้อง ${requests.length} รายการ)`, 'success');
  };
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [mobileSection, setMobileSection] = useState<'org' | 'knowledge' | 'admin' | null>(null);
  const headerRef = useRef<HTMLElement>(null);

  // Bell badge: approvals waiting on me + unseen progress on my own requests
  // "Fully approved" emails to a requester are not approvals; the bell shows them as progress instead
  const pendingApprovalNotifs = myNotifications.filter(n => n.kind !== 'completed' && n.kind !== 'blocked' && !n.actionTaken);
  // A try to change a result that was refused: for the head of accounting to know, until opened
  const blockedNotifs = myNotifications.filter(
    n => n.kind === 'blocked' && !n.read && n.recipientEmail.toLowerCase() === currentUser.email.toLowerCase()
  );
  const bellCount = pendingApprovalNotifs.filter(n => !n.read).length + blockedNotifs.length + unseenStatusUpdateCount;
  const hasAnyNotification = pendingApprovalNotifs.length > 0 || blockedNotifs.length > 0 || myStatusUpdates.length > 0;

  // Progress updates count as seen once the bell dropdown is closed
  const wasNotifOpen = useRef(false);
  useEffect(() => {
    if (wasNotifOpen.current && openMenu !== 'notif') markStatusUpdatesSeen();
    wasNotifOpen.current = openMenu === 'notif';
  }, [openMenu]);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) =>
    setOpenMenu(prev => (prev === menu ? null : menu));

  const goTo = (tab: string) => {
    setActiveTab(tab);
    setActiveArticleId(null);
    setOpenMenu(null);
  };

  const openDept = (dept: DepartmentId) => {
    setActiveDeptFilter(dept);
    goTo(DEPARTMENT_TAB);
  };


  // Close any open menu on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const isHomeActive = activeTab === 'my_workspace';
  const canSeeDashboard = canAccessTab(DASHBOARD_TAB);
  const isDashboardActive = activeTab === DASHBOARD_TAB;
  const isDeptActive = activeTab === DEPARTMENT_TAB;
  const menuDepartments = departments.filter(d => !d.hiddenInMenu);
  const activeDept = isDeptActive ? departments.find(d => d.id === activeDeptFilter) : undefined;
  const isKbActive = activeTab === 'knowledge_base';
  const isAssistActive = activeTab === 'assistance';
  const isDocsActive = activeTab === DOCS_TAB;
  const isKnowledgeActive = isKbActive || isAssistActive || isDocsActive;
  const activeArticle = isKbActive ? knowledgeArticles.find(a => a.id === activeArticleId) : undefined;
  // System-management screens this user may open
  const adminItems = ADMIN_NAV_ITEMS.filter(item => canAccessTab(item.tab));
  const activeAdminItem = adminItems.find(item => item.tab === activeTab);

  // Breadcrumb trail shown under the navbar
  const breadcrumb: string[] = isKbActive
      ? activeArticle
        ? [KNOWLEDGE_LABEL, KB_LABEL, activeArticle.title]
        : [KNOWLEDGE_LABEL, KB_LABEL]
    : isAssistActive
      ? [KNOWLEDGE_LABEL, ASSIST_LABEL]
    : isDocsActive
      ? [KNOWLEDGE_LABEL, FORMS_GROUP_LABEL]
    : activeDept
      ? [DEPT_GROUP_LABEL, activeDept.nameEn]
    : activeAdminItem
      ? [ADMIN_GROUP_LABEL, activeAdminItem.name]
    : isDashboardActive
      ? [DASHBOARD_LABEL]
      : [HOME_LABEL];

  const topLinkClass = (isActive: boolean, isOpen = false) =>
    `h-14 inline-flex items-center gap-1.5 px-3 text-sm border-b-2 transition-colors cursor-pointer whitespace-nowrap focus:outline-hidden focus-visible:bg-red-50 ${
      isActive
        ? 'border-red-600 text-red-700 font-bold'
        : `border-transparent font-medium hover:text-red-700 ${isOpen ? 'text-red-700' : 'text-slate-700'}`
    }`;

  return (
    <header
      ref={headerRef}
      className={`sticky top-0 shrink-0 z-30 bg-white border-b border-slate-200 transition-shadow duration-200 ${
        scrolled ? 'shadow-md' : ''
      }`}
    >
      <div aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-red-700 via-red-500 to-amber-400" />
      <div className="relative max-w-[1280px] mx-auto h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
        {/* Left: Hamburger (mobile/tablet) + Corporate Red Logo */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => toggleMenu('mobile')}
            aria-label={openMenu === 'mobile' ? 'ปิดเมนู' : 'เปิดเมนู'}
            aria-expanded={openMenu === 'mobile'}
            className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
          >
            {openMenu === 'mobile' ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <button
            onClick={() => goTo('my_workspace')}
            className="flex items-center gap-2 text-left focus:outline-hidden cursor-pointer"
          >
            <img src={companyLogo} alt="" className="w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0" />
            <span className="text-lg sm:text-2xl font-black tracking-tight text-red-700 hover:text-red-800 transition-colors whitespace-nowrap">
              DeskOS
            </span>
          </button>
          {!IS_PRODUCTION && (
            <span
              title={`ระบบทดสอบ (${ENV_BADGE})`}
              className={`text-[10px] font-black tracking-wider px-1.5 py-0.5 rounded ${
                ENV_BADGE === 'DEV' ? 'bg-amber-400 text-amber-950' : 'bg-sky-500 text-white'
              }`}
            >
              {ENV_BADGE}
            </span>
          )}
        </div>

        {/* Center: Main menu (desktop) */}
        <nav className="hidden lg:flex items-stretch gap-1 select-none" aria-label="เมนูหลัก">
          <button
            onClick={() => goTo('my_workspace')}
            aria-current={isHomeActive ? 'page' : undefined}
            className={topLinkClass(isHomeActive)}
          >
            <Home className="w-4 h-4" />
            <span>{HOME_LABEL}</span>
          </button>

          {canSeeDashboard && (
            <button
              onClick={() => goTo(DASHBOARD_TAB)}
              aria-current={isDashboardActive ? 'page' : undefined}
              className={topLinkClass(isDashboardActive)}
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>{DASHBOARD_LABEL}</span>
            </button>
          )}

          <div className="relative flex">
            <button
              onClick={() => toggleMenu('org')}
              aria-haspopup="true"
              aria-expanded={openMenu === 'org'}
              className={topLinkClass(isDeptActive, openMenu === 'org')}
            >
              <Building2 className="w-4 h-4" />
              <span>{DEPT_GROUP_LABEL}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${openMenu === 'org' ? 'rotate-180' : ''}`}
              />
            </button>

            {/* หน่วยงาน: a floating card of departments under its button */}
            {openMenu === 'org' && (
              <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-[660px] z-50">
                {/* Small pointer to the button */}
                <span className="absolute left-1/2 -translate-x-1/2 -top-1.5 w-3 h-3 rotate-45 bg-slate-50 border-l border-t border-slate-200" />
                <div className="relative rounded-2xl bg-white border border-slate-200 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.25),0_4px_12px_-4px_rgba(15,23,42,0.08)] overflow-hidden">
                  <div className="px-4 pt-3 pb-2 bg-gradient-to-b from-slate-50 to-white border-b border-slate-100 flex items-baseline justify-between">
                    <span className="text-xs font-bold text-slate-700">{DEPT_GROUP_LABEL}</span>
                    <span className="text-[11px] text-slate-400">{menuDepartments.length} หน่วยงาน</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 p-2.5 max-h-[70vh] overflow-y-auto">
                    {menuDepartments.map(dept => {
                      const isActive = isDeptActive && activeDept?.id === dept.id;
                      return (
                        <button
                          key={dept.id}
                          onClick={() => openDept(dept.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`group flex items-center gap-3 px-2.5 py-2 rounded-xl border text-left transition-all duration-150 cursor-pointer ${
                            isActive
                              ? 'bg-red-50 border-red-200 shadow-xs'
                              : 'border-transparent hover:bg-white hover:border-slate-200 hover:shadow-md hover:-translate-y-px'
                          }`}
                        >
                          <DeptIcon id={dept.id} className="w-10 h-10 transition-transform duration-150 group-hover:scale-110 group-hover:-rotate-3" />
                          <span className="min-w-0">
                            <span
                              className={`block text-[13px] leading-snug line-clamp-2 ${isActive ? 'font-bold text-red-700' : 'font-semibold text-slate-800'}`}
                            >
                              {dept.nameEn}
                            </span>
                            <span className="block text-[11px] text-slate-400 truncate">{dept.nameTh}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="relative flex">
            <button
              onClick={() => toggleMenu('knowledge')}
              aria-haspopup="true"
              aria-expanded={openMenu === 'knowledge'}
              className={topLinkClass(isKnowledgeActive, openMenu === 'knowledge')}
            >
              <BookOpen className="w-4 h-4" />
              <span>{KNOWLEDGE_LABEL}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${openMenu === 'knowledge' ? 'rotate-180' : ''}`}
              />
            </button>

            {openMenu === 'knowledge' && (
              <div className="absolute left-0 top-full mt-px w-80 max-h-[75vh] overflow-y-auto bg-white rounded-b-2xl shadow-xl border border-slate-200 border-t-0 py-2 z-50">
                {KNOWLEDGE_ITEMS.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.tab;
                  return (
                    <button
                      key={item.tab}
                      onClick={() => goTo(item.tab)}
                      className={`w-full flex items-start gap-2.5 px-3.5 py-2.5 text-left border-l-4 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-red-50 text-red-700 border-red-600'
                          : 'border-transparent text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${isActive ? 'text-red-600' : 'text-slate-500'}`} />
                      <span className="min-w-0">
                        <span className={`block text-xs ${isActive ? 'font-bold' : 'font-semibold'}`}>{item.name}</span>
                        <span className="block text-[11px] text-slate-500">{item.hint}</span>
                      </span>
                    </button>
                  );
                })}

              </div>
            )}
          </div>

          {adminItems.length > 0 && (
          <div className="relative flex">
            <button
              onClick={() => toggleMenu('admin')}
              aria-haspopup="true"
              aria-expanded={openMenu === 'admin'}
              className={topLinkClass(Boolean(activeAdminItem), openMenu === 'admin')}
            >
              <span>{ADMIN_GROUP_LABEL}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${openMenu === 'admin' ? 'rotate-180' : ''}`}
              />
            </button>

            {openMenu === 'admin' && (
              <div className="absolute left-0 top-full mt-px w-72 bg-white rounded-b-2xl shadow-xl border border-slate-200 border-t-0 py-2 z-50">
                {adminItems.map(item => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.tab;
                  return (
                    <button
                      key={item.tab}
                      onClick={() => goTo(item.tab)}
                      className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium border-l-4 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-red-50 text-red-700 font-bold border-red-600'
                          : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-red-600' : 'text-slate-500'}`} />
                      <span>{item.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </nav>

        {/* Right Tools: Bell + Profile Avatar */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">

          {/* Notification Bell with unread count */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('notif')}
              aria-expanded={openMenu === 'notif'}
              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors relative border border-slate-200 cursor-pointer"
              title="การแจ้งเตือน"
            >
              <Bell className="w-4 h-4" />
              {bellCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 flex items-center justify-center rounded-full bg-red-600 text-white text-[10px] font-bold leading-none ring-2 ring-white">
                  {bellCount}
                </span>
              )}
            </button>

            {openMenu === 'notif' && (
              <div className="absolute -right-10 sm:right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-xl border border-slate-200 py-3 z-50">
                <div className="px-4 pb-2 border-b border-slate-100">
                  <h4 className="text-sm font-bold text-slate-800">การแจ้งเตือน</h4>
                </div>

                <div className="max-h-80 overflow-y-auto">
                  {/* Approvals waiting on me (approvers only) */}
                  {pendingApprovalNotifs.length > 0 && (
                    <div>
                      <div className="px-4 pt-2.5 pb-1 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <span>รอคุณอนุมัติ</span>
                        <span className="bg-red-50 text-red-700 px-2 py-0.5 rounded-full normal-case tracking-normal">
                          {pendingApprovalNotifs.length}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {pendingApprovalNotifs.map(item => (
                          <div
                            key={item.id}
                            onClick={() => {
                              setSelectedNotificationId(item.id);
                              setIsEmailSimulatorModalOpen(true);
                              setOpenMenu(null);
                            }}
                            className={`p-3 hover:bg-red-50/50 cursor-pointer transition-colors ${
                              !item.read ? 'bg-red-50/30' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-red-700">{item.requestCode}</span>
                              <span className="text-slate-400 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {item.createdAt}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-slate-800 mt-0.5 truncate">{item.requestTitle}</p>
                            <div className="mt-1 flex items-center justify-between text-[10px]">
                              <span className="text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded font-medium">
                                {item.stepTitle}
                              </span>
                              
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {blockedNotifs.length > 0 && (
                    <div>
                      <div className="px-4 pt-2.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">แจ้งเพื่อทราบ</div>
                      <div className="divide-y divide-slate-100">
                        {blockedNotifs.map(item => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              markNotificationRead(item.id);
                              setActiveRequestId(item.requestId);
                              setOpenMenu(null);
                            }}
                            className="block w-full text-left p-3 hover:bg-amber-50 cursor-pointer transition-colors"
                          >
                            <span className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-red-700">{item.requestCode}</span>
                              <span className="text-slate-400">{item.createdAt}</span>
                            </span>
                            <span className="block text-xs font-semibold text-slate-800 mt-0.5">{item.stepTitle}</span>
                            <span className="block text-[11px] text-slate-500 mt-0.5 break-words">โดย {item.senderName}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Progress on my own requests */}
                  {myStatusUpdates.length > 0 && (
                    <div>
                      <div className="px-4 pt-2.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        คำร้องของฉัน
                      </div>
                      <div className="divide-y divide-slate-100">
                        {myStatusUpdates.map(update => (
                          <div
                            key={update.key}
                            onClick={() => {
                              setActiveRequestId(update.requestId);
                              setOpenMenu(null);
                            }}
                            className="p-3 hover:bg-slate-50 cursor-pointer transition-colors"
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-red-700">{update.requestCode}</span>
                              <span className="text-slate-400 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {update.timestamp}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-slate-800 mt-0.5 truncate">{update.requestTitle}</p>
                            <p
                              className={`mt-1 text-[11px] font-medium ${
                                update.kind === 'returned'
                                  ? 'text-rose-700'
                                  : update.kind === 'completed'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {update.message}
                            </p>
                            {update.kind === 'returned' && update.comment && (
                              <p className="mt-0.5 text-[11px] text-slate-500 truncate">{update.comment}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {!hasAnyNotification && (
                    <p className="px-4 py-6 text-center text-xs text-slate-400">ยังไม่มีการแจ้งเตือน</p>
                  )}
                </div>

                {myNotifications.length > 0 && (
                  <div className="px-4 pt-2 border-t border-slate-100 text-center">
                    <button
                      onClick={() => {
                        setIsEmailSimulatorModalOpen(true);
                        setOpenMenu(null);
                      }}
                      className="text-xs font-bold text-red-600 hover:text-red-800 cursor-pointer"
                    >
                      ดูอีเมลทั้งหมด
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Profile: the signed-in employee and sign-out */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('profile')}
              aria-expanded={openMenu === 'profile'}
              title={currentUser.name}
              className="flex items-center gap-1.5 p-0.5 rounded-full hover:ring-2 hover:ring-red-400 transition-all focus:outline-hidden cursor-pointer"
            >
              <img
                src={currentUser.avatar}
                alt={currentUser.name}
                className="w-8 h-8 rounded-full object-cover ring-2 ring-red-600/30"
              />
              <ChevronDown className="w-3 h-3 text-slate-400 hidden sm:block" />
            </button>

            {openMenu === 'profile' && (
              <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-xl border border-slate-200 py-2 z-50">
                <div className="px-4 py-3 flex items-center gap-3">
                  <img
                    src={currentUser.avatar}
                    alt=""
                    className="w-11 h-11 rounded-full object-cover ring-1 ring-slate-200 shrink-0"
                  />
                  <div className="min-w-0 text-xs">
                    <p className="text-sm font-bold text-slate-900 truncate">{currentUser.name}</p>
                    <p className="text-slate-600 truncate">{currentUser.position}</p>
                    <p className="text-red-700 font-medium truncate">{currentUser.departmentName}</p>
                    <p className="text-slate-400 font-mono text-[11px] truncate">{user.email}</p>
                  </div>
                </div>

                {isAdminLogin && (
                  <p className="mx-4 mb-2 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-100 rounded-lg px-2 py-1">
                    ผู้ดูแลระบบ
                  </p>
                )}
                {!isLinkedAccount && (
                  <p className="mx-4 mb-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                    ยังไม่มีใน Employee Directory
                  </p>
                )}
                {isAdminLogin && (
                  <div className="px-4 pt-1.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={downloadBackup}
                      className="w-full inline-flex items-center gap-1.5 py-2 text-xs font-semibold text-slate-600 hover:text-red-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      สำรองข้อมูล
                    </button>
                  </div>
                )}

                {/* Sign out */}
                <div className="px-4 pt-1.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={signOutUser}
                    className="w-full inline-flex items-center gap-1.5 py-2 text-xs font-semibold text-slate-600 hover:text-red-700 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    ออกจากระบบ
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile / Tablet: vertical accordion menu */}
      {openMenu === 'mobile' && (
        <nav
          aria-label="เมนูหลัก"
          className="lg:hidden absolute left-0 right-0 top-14 mt-px max-h-[calc(100vh-3.5rem)] overflow-y-auto bg-white border-b border-slate-200 shadow-xl z-40 px-3 py-2 select-none"
        >
          <button
            onClick={() => goTo('my_workspace')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg border-l-4 text-sm text-left cursor-pointer ${
              isHomeActive
                ? 'bg-red-50 text-red-700 font-bold border-red-600'
                : 'border-transparent text-slate-700 font-medium hover:bg-slate-50'
            }`}
          >
            <Home className={`w-4 h-4 ${isHomeActive ? 'text-red-600' : 'text-slate-500'}`} />
            <span>{HOME_LABEL}</span>
          </button>
          {canSeeDashboard && (
            <button
              onClick={() => goTo(DASHBOARD_TAB)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg border-l-4 text-sm text-left cursor-pointer ${
                isDashboardActive
                  ? 'bg-red-50 text-red-700 font-bold border-red-600'
                  : 'border-transparent text-slate-700 font-medium hover:bg-slate-50'
              }`}
            >
              <LayoutDashboard className={`w-4 h-4 ${isDashboardActive ? 'text-red-600' : 'text-slate-500'}`} />
              <span>{DASHBOARD_LABEL}</span>
            </button>
          )}
          {/* Accordion: หน่วยงาน */}
          <button
            onClick={() => setMobileSection(prev => (prev === 'org' ? null : 'org'))}
            aria-expanded={mobileSection === 'org'}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border-l-4 border-transparent text-sm text-left cursor-pointer hover:bg-slate-50 ${
              isDeptActive ? 'text-red-700 font-bold' : 'text-slate-700 font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Building2 className={`w-4 h-4 ${isDeptActive ? 'text-red-600' : 'text-slate-500'}`} />
              {DEPT_GROUP_LABEL}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${mobileSection === 'org' ? 'rotate-180' : ''}`}
            />
          </button>
          {mobileSection === 'org' && (
            <div className="pl-3 pb-1 space-y-0.5">
              {menuDepartments.map(dept => {
                const isActive = isDeptActive && activeDept?.id === dept.id;
                return (
                  <button
                    key={dept.id}
                    onClick={() => openDept(dept.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border-l-4 text-left cursor-pointer ${
                      isActive
                        ? 'bg-red-50 text-red-700 font-bold border-red-600'
                        : 'border-transparent text-slate-700 font-medium hover:bg-slate-50'
                    }`}
                  >
                    <DeptIcon id={dept.id} className="w-7 h-7" />
                    <span className="min-w-0">
                      <span className="block text-xs truncate">{dept.nameEn}</span>
                      <span className="block text-[11px] text-slate-400 font-normal truncate">{dept.nameTh}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            onClick={() => setMobileSection(prev => (prev === 'knowledge' ? null : 'knowledge'))}
            aria-expanded={mobileSection === 'knowledge'}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border-l-4 border-transparent text-sm text-left cursor-pointer hover:bg-slate-50 ${
              isKnowledgeActive ? 'text-red-700 font-bold' : 'text-slate-700 font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <BookOpen className={`w-4 h-4 ${isKnowledgeActive ? 'text-red-600' : 'text-slate-500'}`} />
              {KNOWLEDGE_LABEL}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${mobileSection === 'knowledge' ? 'rotate-180' : ''}`}
            />
          </button>
          {mobileSection === 'knowledge' && (
            <div className="pl-3 pb-1 space-y-0.5">
              {KNOWLEDGE_ITEMS.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.tab;
                return (
                  <button
                    key={item.tab}
                    onClick={() => goTo(item.tab)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border-l-4 text-xs text-left cursor-pointer ${
                      isActive
                        ? 'bg-red-50 text-red-700 font-bold border-red-600'
                        : 'border-transparent text-slate-700 font-medium hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-red-600' : 'text-slate-400'}`} />
                    <span>{item.name}</span>
                  </button>
                );
              })}

            </div>
          )}

          {/* Accordion: การจัดการระบบ (only the screens this user may open) */}
          {adminItems.length > 0 && (
          <>
          <button
            onClick={() => setMobileSection(prev => (prev === 'admin' ? null : 'admin'))}
            aria-expanded={mobileSection === 'admin'}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border-l-4 border-transparent text-sm text-left cursor-pointer hover:bg-slate-50 ${
              activeAdminItem ? 'text-red-700 font-bold' : 'text-slate-700 font-medium'
            }`}
          >
            <span>{ADMIN_GROUP_LABEL}</span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${mobileSection === 'admin' ? 'rotate-180' : ''}`}
            />
          </button>
          {mobileSection === 'admin' && (
            <div className="pl-3 pb-1 space-y-0.5">
              {adminItems.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.tab;
                return (
                  <button
                    key={item.tab}
                    onClick={() => goTo(item.tab)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border-l-4 text-xs text-left cursor-pointer ${
                      isActive
                        ? 'bg-red-50 text-red-700 font-bold border-red-600'
                        : 'border-transparent text-slate-700 font-medium hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-red-600' : 'text-slate-400'}`} />
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </div>
          )}
          </>
          )}
        </nav>
      )}

      {/* Breadcrumb */}
      <div className="border-t border-slate-100 bg-slate-50/70">
        <ol
          aria-label="Breadcrumb"
          className="max-w-[1280px] mx-auto px-4 sm:px-6 h-8 flex items-center gap-1.5 text-xs text-slate-500 min-w-0"
        >
          {breadcrumb.map((label, index) => {
            const isLast = index === breadcrumb.length - 1;
            return (
              <li key={label} className="flex items-center gap-1.5 min-w-0">
                {index > 0 && <ChevronRight className="w-3 h-3 text-slate-300 shrink-0" />}
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={`truncate ${isLast ? 'font-bold text-red-700' : ''}`}
                >
                  {label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </header>
  );
};
