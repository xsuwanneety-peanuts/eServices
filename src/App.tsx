/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AppProvider, DASHBOARD_TAB, DEPARTMENT_TAB, DOCS_TAB, useApp } from './context/AppContext';
import { BottleneckDashboardView } from './components/BottleneckDashboardView';
import { DepartmentWorkspaceView } from './components/DepartmentWorkspaceView';
import { InternalDocsView } from './components/InternalDocsView';
import { AuthGate, FullScreenLoader, useAuth } from './components/AuthGate';
import { Navbar } from './components/Navbar';
import { DevActAsBar } from './components/DevActAsBar';
import { DEV_ACT_AS } from './utils/devActAs';
import { DashboardView } from './components/DashboardView';
import { AccessControlView } from './components/AccessControlView';
import { WorkflowBuilderView } from './components/WorkflowBuilderView';
import { EmployeeDirectoryView } from './components/EmployeeDirectoryView';
import { FormModals } from './components/FormModals';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { AssistanceView } from './components/AssistanceView';
import { NewRequestModal } from './components/NewRequestModal';
import { EmailSimulatorModal } from './components/EmailSimulatorModal';
import { RequestDetailModal } from './components/RequestDetailModal';
import { PrintSlipModal } from './components/PrintSlipModal';
import { ConfirmDialogHost } from './components/ConfirmDialog';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';

const AppContent: React.FC = () => {
  const { activeTab, canAccessTab, toast, dataReady, employees, isLinkedAccount, isDisabledAccount } = useApp();
  const { user, isAdminLogin, signOutUser } = useAuth();
  const [isScrolled, setIsScrolled] = useState(false);

  if (!dataReady) return <FullScreenLoader message="กำลังโหลดข้อมูล..." />;

  // No employees yet (a fresh project): admins go in to set things up, everyone else waits
  if (employees.length === 0 && !isAdminLogin) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="max-w-sm text-center space-y-3">
          <p className="text-2xl font-black text-red-700">DeskOS</p>
          <p className="text-sm font-bold text-slate-800">ระบบยังไม่มีข้อมูลพนักงาน</p>
          <p className="text-xs text-slate-500">
            ผู้ดูแลระบบต้องเข้าสู่ระบบเพื่อเพิ่มพนักงานใน Employee Directory ก่อน
          </p>
          <button
            type="button"
            onClick={signOutUser}
            className="text-xs font-bold text-red-600 hover:text-red-800 cursor-pointer"
          >
            ออกจากระบบ
          </button>
        </div>
      </div>
    );
  }

  // In the directory, but switched off by an admin
  if (isDisabledAccount) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="max-w-sm text-center space-y-3">
          <p className="text-2xl font-black text-red-700">DeskOS</p>
          <p className="text-sm font-bold text-slate-800">บัญชีนี้ถูกปิดการใช้งาน</p>
          <p className="text-xs text-slate-500 leading-relaxed">
            บัญชี <span className="font-mono text-slate-700">{user.email}</span> เข้าใช้งานระบบไม่ได้
            กรุณาติดต่อฝ่าย Information Technology หากต้องการเปิดใช้งานอีกครั้ง
          </p>
          <button
            type="button"
            onClick={signOutUser}
            className="text-xs font-bold text-red-600 hover:text-red-800 cursor-pointer"
          >
            ออกจากระบบ
          </button>
        </div>
      </div>
    );
  }

  // Signed in, but nobody in the Employee Directory has this email yet
  if (!isLinkedAccount && !isAdminLogin) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="max-w-sm text-center space-y-3">
          <p className="text-2xl font-black text-red-700">DeskOS</p>
          <p className="text-sm font-bold text-slate-800">ยังไม่พบข้อมูลพนักงานของบัญชีนี้</p>
          <p className="text-xs text-slate-500 leading-relaxed">
            บัญชี <span className="font-mono text-slate-700">{user.email}</span> ยังไม่มีใน Employee Directory
            กรุณาติดต่อฝ่าย Information Technology ให้เพิ่มพนักงานด้วยอีเมลนี้
          </p>
          <button
            type="button"
            onClick={signOutUser}
            className="text-xs font-bold text-red-600 hover:text-red-800 cursor-pointer"
          >
            ออกจากระบบ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col app-backdrop text-slate-800 overflow-hidden">
      {/* Local development only: test as another employee (left out of every build) */}
      {DEV_ACT_AS && <DevActAsBar />}
      {/* Top Navigation Bar + Mega Menu, pinned above the scrolling content */}
      <Navbar scrolled={isScrolled} />

      {/* Scrollable Main Workspace Content (full width, centered, max 1280px) */}
      <main
        onScroll={event => setIsScrolled(event.currentTarget.scrollTop > 4)}
        className="flex-1 overflow-y-auto py-4 sm:py-6 lg:py-7"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6">
          {activeTab === 'my_workspace' && <DashboardView />}
          {activeTab === 'access_control' && <AccessControlView />}
          {activeTab === 'workflow_builder' && <WorkflowBuilderView />}
          {activeTab === 'employee_directory' && <EmployeeDirectoryView />}
          {activeTab === 'knowledge_base' && <KnowledgeBaseView />}
          {activeTab === 'assistance' && <AssistanceView />}
          {activeTab === DOCS_TAB && <InternalDocsView />}
          {activeTab === DEPARTMENT_TAB && <DepartmentWorkspaceView />}
          {activeTab === DASHBOARD_TAB && canAccessTab(DASHBOARD_TAB) && <BottleneckDashboardView />}
        </div>
      </main>

      {/* Global Modals */}
      <NewRequestModal />
      <FormModals />
      <EmailSimulatorModal />
      <RequestDetailModal />
      <PrintSlipModal />
      <ConfirmDialogHost />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center space-x-2.5 px-4 py-3 rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-700 animate-in fade-in slide-in-from-bottom-5 duration-200">
          {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />}
          {toast.type === 'warning' && <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />}
          {toast.type === 'info' && <Info className="w-5 h-5 text-blue-400 shrink-0" />}
          <span className="text-xs sm:text-sm font-medium">{toast.message}</span>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <AuthGate>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </AuthGate>
  );
}
