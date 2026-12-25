import React, { createContext, useContext, useEffect, useRef, useState, useMemo } from 'react';
import {
  DepartmentId,
  StepTask,
  DepartmentInfo,
  UserPersona,
  MenuItemPermission,
  WorkflowDefinition,
  ApprovalStepConfig,
  DocumentRequest,
  ActionEmailNotification,
  ApprovalAuditEntry,
  ItRequestCategory,
  KnowledgeArticle,
  KbAttachment,
  KbVisibility,
  MemoData,
  ItRequestData,
  VendorMasterData,
  PoRequestData,
  QuotationData,
  RequestDraft,
  ProgressUpdate,
  TeamTask,
  WorkStatus,
} from '../types';
import {
  MEMO_FORM,
  MEMO_SEED_MARKER,
  MEMO_WORKFLOW,
  memoAnswers,
  memoDetails,
  thaiDate,
} from '../utils/memo';
import {
  PO_FORM,
  PO_SEED_MARKER,
  PO_WORKFLOW,
  poAnswers,
  poDetails,
} from '../utils/poRequest';
import { INCIDENT_FORM, INCIDENT_SEED_MARKER, INCIDENT_WORKFLOW } from '../utils/incident';
import {
  QUOTATION_FORM,
  QUOTATION_SEED_MARKER,
  QUOTATION_WORKFLOW,
  longThaiDate,
  quotationAnswers,
  quotationDetails,
  quotationTitle,
} from '../utils/quotation';
import {
  IT_REQUEST_FORM,
  IT_REQUEST_SEED_MARKER,
  buildItRequestWorkflow,
  itRequestAnswers,
  itRequestDetails,
  itRequestTitle,
} from '../utils/itRequest';
import {
  VENDOR_FORM,
  VENDOR_SEED_MARKER,
  VENDOR_FLOW_V2_MARKER,
  VENDOR_FLOW_V3_MARKER,
  VENDOR_WORKFLOW,
  vendorAnswers,
  vendorDetails,
  vendorCodeOf,
  vendorResubmitted,
  vendorSelfApproval,
  type VendorRequestFields,
  vendorTitle,
} from '../utils/vendorMaster';
import { deleteKbFiles, uploadKbFile } from '../utils/kbFiles';
import type { FileText } from '../utils/fileText';
import { departmentsByEmail, handledBy, isOpenRequest, workLabel } from '../utils/workBoard';
import {
  CORPORATE_DEPARTMENTS,
  USER_PERSONAS,
  INITIAL_MENU_PERMISSIONS,
  INITIAL_WORKFLOWS,
  INITIAL_REQUESTS,
  initialsAvatar,
} from '../data/mockData';
import { resolveStepApprover } from '../utils/approvers';
import {
  nextStepIndex,
  oneClickAllowed,
  resubmitStartIndex,
  stepsForResubmit,
  stepsForReturnToStep,
  stepsMatchFlow,
} from '../utils/stepFlow';
import { AddedStep, isOfferedForm, nextRequestCodeFor } from '../utils/forms';
import { isArray, usePersistentState } from '../utils/persistentState';
import { DEV_ACT_AS, readDevActAs, writeDevActAs } from '../utils/devActAs';
import { seedCollectionsOnce, useDataCollection } from '../utils/dataCollection';
import { useAuth } from '../components/AuthGate';
import { SEED_SAMPLE_DATA } from '../lib/env';
import { ServerError } from '../utils/serverApi';
import { CustomFormInput, FORM_CODE_PREFIX } from '../utils/forms';

const ADMIN_TABS = ['access_control', 'workflow_builder', 'employee_directory'];
/** หน่วยงาน › one department's page (which one: activeDeptFilter). */
export const DEPARTMENT_TAB = 'department_view';
/** Knowledge › เอกสารภายใน: the forms page. */
export const DOCS_TAB = 'internal_docs';
/** แดชบอร์ด: where open work waits, by department. Directors and admins only. */
export const DASHBOARD_TAB = 'dashboard';

/** What the requester changed on a returned request. */
interface ResubmitInput {
  title: string;
  details: string;
  note: string;
  memo?: Pick<MemoData, 'to' | 'background' | 'summary'>;
  /** A Vendor Master Request is fixed in its own form: sections 01–04 and the files. */
  vendor?: { fields: VendorRequestFields; attachments: NonNullable<DocumentRequest['attachments']> };
}

const UNASSIGNED_APPROVER = 'ยังไม่ได้กำหนดผู้อนุมัติ';

/** Audit-trail fields for the person who must decide a step (or a placeholder when none is set up). */
const approverFields = (
  step: ApprovalStepConfig | undefined,
  requestorId: string,
  employees: UserPersona[]
): Pick<ApprovalAuditEntry, 'approverName' | 'approverRole' | 'approverEmail' | 'approverDepartmentId' | 'task'> => {
  // A step open to a whole department has no single person until someone picks it up
  if (step?.approverType === 'department' && step.approverDepartmentId) {
    const dept = CORPORATE_DEPARTMENTS.find(d => d.id === step.approverDepartmentId);
    return {
      approverName: `ทีม ${dept?.nameEn ?? step.approverDepartmentId}`,
      approverRole: step.title,
      approverEmail: '',
      approverDepartmentId: step.approverDepartmentId,
      task: step.task,
    };
  }
  const approver = step ? resolveStepApprover(step, requestorId, employees) : undefined;
  if (step?.task) {
    return approver
      ? { approverName: approver.name, approverRole: approver.position, approverEmail: approver.email, task: step.task }
      : { approverName: UNASSIGNED_APPROVER, approverRole: step.title, approverEmail: '', task: step.task };
  }
  return approver
    ? { approverName: approver.name, approverRole: approver.position, approverEmail: approver.email }
    : { approverName: UNASSIGNED_APPROVER, approverRole: step?.title ?? '', approverEmail: '' };
};

// Sample requests: point every step that is not decided yet at the approver from the directory
const INITIAL_REQUESTS_RESOLVED: DocumentRequest[] = INITIAL_REQUESTS.map(req => {
  const wf = INITIAL_WORKFLOWS.find(w => w.id === req.workflowId);
  return {
    ...req,
    steps: req.steps.map((step, idx) =>
      step.status === 'pending' || step.status === 'waiting'
        ? { ...step, ...approverFields(wf?.steps[idx], req.requestorId, USER_PERSONAS) }
        : step
    ),
  };
});

// Sample notifications: one approval email for every request waiting on someone
const INITIAL_NOTIFICATIONS: ActionEmailNotification[] = INITIAL_REQUESTS_RESOLVED.flatMap(req => {
  const step = req.steps[req.currentStepIndex];
  if (req.status !== 'in_review' || step?.status !== 'pending' || !step.approverEmail) return [];
  return [
    {
      id: `email-${req.id}-${req.currentStepIndex}`,
      requestId: req.id,
      requestCode: req.code,
      requestTitle: req.title,
      recipientEmail: step.approverEmail,
      recipientName: step.approverName,
      senderName: 'ระบบเอกสารภายในองค์กร DeskOS',
      stepTitle: step.stepTitle,
      createdAt: req.steps[req.currentStepIndex - 1]?.timestamp ?? req.updatedAt,
      read: false,
      priority: req.priority,
    },
  ];
});

const isAdminRole = (user: UserPersona) =>
  user.role === 'admin' || user.role === 'director' || user.role === 'system_admin';

// Who may open each screen. System-management screens need an individual admin sign-in;
// the server refuses everyone else's writes there too (lib/data_rules.php).
const canUserAccessTab = (isAdminLogin: boolean, tab: string): boolean =>
  !ADMIN_TABS.includes(tab) || isAdminLogin;

// Stand-in while the employee list is still loading, so derived values never see undefined
const NO_USER: UserPersona = {
  id: '',
  name: '',
  email: '',
  departmentId: 'it',
  departmentName: '',
  position: '',
  role: 'employee',
  avatar: '',
};

/** A progress update on one of the current user's own requests. */
export interface RequestStatusUpdate {
  key: string;
  requestId: string;
  requestCode: string;
  requestTitle: string;
  kind: 'progress' | 'completed' | 'returned';
  message: string;
  comment?: string;
  timestamp: string;
}

/** What the article editor sends when saving. */
export interface KnowledgeArticleInput {
  title: string;
  summary: string;
  departmentId: DepartmentId;
  tags: string[];
  visibility: KbVisibility;
  /** With 'department': emails of people from other departments who may also read it. */
  sharedWith: string[];
  /** Plain text of the content. */
  body: string;
  content: KnowledgeArticle['content'];
  /** Attachments already saved that the author kept. */
  keptAttachments: KbAttachment[];
  newFiles: File[];
  /** The words read from each new file (same order as newFiles), kept for the AI. */
  newFileTexts?: FileText[];
}

interface AppContextType {
  // Corporate departments
  departments: DepartmentInfo[];

  /** The employee who is signed in, matched by sign-in email in the Employee Directory. */
  currentUser: UserPersona;
  /** Local development only: test as another employee (see devActAs.ts). */
  devActAs: { allowed: boolean; actingAs?: UserPersona; set: (employeeId: string) => void };
  /** False when the signed-in email is not in the Employee Directory yet. */
  isLinkedAccount: boolean;
  /** The signed-in account is in the directory but has been switched off. */
  isDisabledAccount: boolean;
  deleteEmployee: (id: string) => void;

  // Employee Directory (also the source of approvers and email recipients)
  employees: UserPersona[];
  addEmployee: (employee: Omit<UserPersona, 'id' | 'avatar' | 'departmentName'>) => void;
  updateEmployee: (id: string, patch: Partial<Omit<UserPersona, 'id'>>) => void;

  /** True once the shared data has loaded from the server. */
  dataReady: boolean;

  // Navigation
  activeTab: string;
  setActiveTab: (tab: string) => void;
  /** The department shown on the หน่วยงาน page. */
  activeDeptFilter: DepartmentId | null;
  setActiveDeptFilter: (dept: DepartmentId | null) => void;
  /** Forms on offer in the แบบฟอร์ม menu that the signed-in user may fill in. */
  offeredForms: MenuItemPermission[];
  /** Form being filled in (null when none is open). */
  fillingFormId: string | null;
  setFillingFormId: (id: string | null) => void;
  /** The signed-in person's saved request drafts, latest first. */
  requestDrafts: RequestDraft[];
  /** The draft the open form was opened from (null for a blank form). */
  resumingDraft: RequestDraft | null;
  /** Open a draft's form, filled in with what was saved. */
  openDraft: (draft: RequestDraft) => void;
  /** Save a form as a draft (or update the draft `draftId`); returns the draft's id. */
  saveRequestDraft: (
    form: Pick<MenuItemPermission, 'id' | 'menuName'>,
    title: string,
    state: unknown,
    draftId?: string
  ) => string;
  deleteRequestDraft: (id: string) => void;
  /** Form builder: null = closed; `form: null` = a new form for that department. */
  formBuilder: { deptId: DepartmentId; form: MenuItemPermission | null } | null;
  setFormBuilder: (state: { deptId: DepartmentId; form: MenuItemPermission | null } | null) => void;
  /** Knowledge Base article being read (null shows the article list). */
  activeArticleId: string | null;
  setActiveArticleId: (id: string | null) => void;
  /** Articles employees wrote (newest first), then the built-in sample articles. */
  knowledgeArticles: KnowledgeArticle[];
  /** Whether the signed-in user may write knowledge articles. */
  canWriteArticles: boolean;
  /** Employee-written articles can be changed by their author and by admins. */
  canEditArticle: (article: KnowledgeArticle) => boolean;
  /** Save an article; resolves to its id, or null when saving failed. */
  saveArticle: (input: KnowledgeArticleInput, existingId?: string) => Promise<string | null>;
  deleteArticle: (id: string) => Promise<void>;

  // Permissions (Top-Right Screen: ตั้งค่าสิทธิ์เข้าถึง)
  menuPermissions: MenuItemPermission[];
  /** Sets which departments may use the given forms: form id → department → allowed. */
  setFormsAccess: (changes: Record<string, Record<DepartmentId, boolean>>) => void;
  /** Whether the signed-in user may build forms for this department (its members, and admins). */
  canManageForms: (deptId: DepartmentId) => boolean;
  /** Whether the signed-in user may edit or delete this department-built form. */
  canEditForm: (form: MenuItemPermission) => boolean;
  /** Create (no existingId) or update a department-built form and its approval workflow. */
  saveCustomForm: (deptId: DepartmentId, input: CustomFormInput, existingId?: string) => void;
  deleteCustomForm: (formId: string) => void;
  isMenuPermittedForUser: (menuCode: string) => boolean;

  // Workflows (Bottom-Right Screen: ตั้งค่า Flow อนุมัติ & แจ้งเตือนอีเมล)
  workflows: WorkflowDefinition[];
  selectedWorkflowId: string;
  setSelectedWorkflowId: (id: string) => void;
  activeWorkflow: WorkflowDefinition | undefined;
  updateWorkflowStep: (stepId: string, patch: Partial<ApprovalStepConfig>) => void;
  addWorkflowStep: (afterIndex: number) => void;
  removeWorkflowStep: (stepId: string) => void;
  moveWorkflowStep: (stepId: string, direction: 'up' | 'down') => void;
  saveWorkflowChanges: () => void;

  // Requests
  requests: DocumentRequest[];
  /**
   * `pickedApprovers` maps a step id to the employee the requester chose, for steps whose
   * approver is picked on the form ('requester_picks').
   */
  createNewRequest: (
    newReq: Partial<DocumentRequest>,
    pickedApprovers?: Record<string, string>,
    /** Steps the requester added on a form that allows it, run after the form's own steps. */
    addedSteps?: AddedStep[]
  ) => DocumentRequest;
  /** `record` is what the person acting filled in, for steps that record something (IT work, acceptance). */
  approveRequest: (
    requestId: string,
    comment?: string,
    record?: Pick<ItRequestData, 'work'> | Pick<ItRequestData, 'acceptance'>,
    /** What an Accounting step of a Vendor Master Request recorded (review, maker, checker). */
    vendorRecord?: Partial<VendorMasterData>
  ) => void;
  /** `vendorRecord`: what the head's check recorded, kept with a Vendor request sent back. */
  rejectRequest: (requestId: string, reason: string, vendorRecord?: Partial<VendorMasterData>) => void;
  /** Turn the request down for good (ไม่อนุมัติ): it closes and cannot be sent again. */
  declineRequest: (requestId: string, reason: string) => void;
  /** Send the current step back to the earlier step with task `toTask` (head of accounting → maker). */
  returnToStep: (requestId: string, toTask: StepTask, reason: string) => void;
  /** Hand the current step to another employee instead of deciding it (Ticket Request). */
  forwardRequest: (requestId: string, toEmployeeId: string, reason: string) => void;
  /** Requester fixes a returned request and sends it back to the step that returned it. */
  resubmitRequest: (
    requestId: string,
    input: ResubmitInput
  ) => void;
  activeRequest: DocumentRequest | null;
  setActiveRequestId: (id: string | null) => void;

  // Approval notifications
  emailNotifications: ActionEmailNotification[];
  selectedNotification: ActionEmailNotification | null;
  setSelectedNotificationId: (id: string | null) => void;
  executeEmailAction: (notificationId: string, action: 'approved' | 'rejected', comment?: string) => void;

  // Modals
  isNewRequestModalOpen: boolean;
  setIsNewRequestModalOpen: (open: boolean) => void;
  selectedItRequestCategory: ItRequestCategory;
  setSelectedItRequestCategory: (cat: ItRequestCategory) => void;
  openNewRequestModal: (category?: ItRequestCategory) => void;
  isEmailSimulatorModalOpen: boolean;
  setIsEmailSimulatorModalOpen: (open: boolean) => void;
  isPrintModalOpen: boolean;
  setIsPrintModalOpen: (open: boolean) => void;

  // Toast
  toast: { message: string; type: 'success' | 'info' | 'warning' } | null;
  showToast: (message: string, type?: 'success' | 'info' | 'warning') => void;

  // Role-based visibility
  /** Directors and admins: see everything and manage the system. */
  isSystemAdmin: boolean;
  /** Opens the system-management menus: an ADMIN_EMAILS account or the ผู้ดูแลระบบ role. */
  isAdminLogin: boolean;
  /** Whether the current user may open the given screen. */
  canAccessTab: (tab: string) => boolean;
  /** Anyone who takes part in approving requests (not a plain requester). */
  canApprove: boolean;
  /** True when the current step of the request is waiting on the current user. */
  canActOnRequest: (request: DocumentRequest) => boolean;
  /** Whether the person who may act on the current step may also hand it to someone else. */
  canForwardRequest: (request: DocumentRequest) => boolean;
  /** Whether the signed-in person may move this request on a work board. */
  canMoveWork: (request: DocumentRequest) => boolean;
  setWorkStatus: (requestId: string, status: WorkStatus) => void;
  /** Tasks departments added to their work boards by hand. */
  teamTasks: TeamTask[];
  canAddTeamTask: (deptId: DepartmentId) => boolean;
  canEditTeamTask: (task: TeamTask) => boolean;
  canDeleteTeamTask: (task: TeamTask) => boolean;
  saveTeamTask: (
    input: Pick<TeamTask, 'departmentId' | 'title' | 'project' | 'note' | 'noteContent' | 'workStatus' | 'dueDate'> & {
      /** The people on it; a task saved before several were allowed passes assigneeEmail instead. */
      assigneeEmails?: string[];
      assigneeEmail?: string;
    },
    existingId?: string
  ) => void;
  deleteTeamTask: (id: string) => void;
  /** Whether the signed-in person may write progress notes on this request (its handling team). */
  canUpdateProgress: (request: DocumentRequest) => boolean;
  addRequestUpdate: (requestId: string, text: string) => void;
  addTaskUpdate: (taskId: string, text: string, percent?: number) => void;
  /** Whoever wrote a progress note (or an admin) may change or delete it; system lines stay. */
  canChangeUpdate: (update: ProgressUpdate) => boolean;
  /** New text for a progress note, or null to delete it. */
  changeProgressUpdate: (target: { kind: 'request' | 'task'; id: string }, updateId: string, text: string | null) => void;
  canViewRequest: (request: DocumentRequest) => boolean;
  /** Requests submitted by the current user. */
  myRequests: DocumentRequest[];
  /** Requests whose current step is waiting on the current user. */
  approvalQueue: DocumentRequest[];
  /** Approval notifications addressed to the current user. */
  myNotifications: ActionEmailNotification[];
  /** Progress updates on the current user's own requests, newest first. */
  myStatusUpdates: RequestStatusUpdate[];
  unseenStatusUpdateCount: number;
  markStatusUpdatesSeen: () => void;

  // Stats
  userPendingCount: number;
  userApprovedCount: number;
  userTotalCount: number;
}

const AppContext = createContext<AppContextType | undefined>(undefined);


export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Admins are the accounts in ADMIN_EMAILS, plus employees given the ผู้ดูแลระบบ role (below)
  const { user, isAdminLogin: isBuiltInAdmin } = useAuth();
  const signedInEmail = (user.email ?? '').toLowerCase();

  // Write failures (e.g. editing admin-only data) are reported, and the next read from the
  // server puts the shared data back the way it was
  const handleWriteError = (error: unknown) => {
    const code = (error as { code?: string })?.code;
    // The DeskOS server explains in Thai why it refused (no permission, someone saved first)
    if (error instanceof ServerError && error.status > 0) {
      showToast(error.message, 'warning');
      return;
    }
    showToast(
      code === 'permission-denied'
        ? 'บัญชีนี้ไม่มีสิทธิ์แก้ไขข้อมูลส่วนนี้'
        : 'บันทึกข้อมูลไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่',
      'warning'
    );
  };

  // Shared through the DeskOS server: every device sees the same data
  const [employees, setEmployees, employeesLoaded] = useDataCollection<UserPersona>('employees', handleWriteError);

  // Each account is one employee: the directory entry with the same email as the sign-in
  const directoryEntry = employees.find(e => e.email.toLowerCase() === signedInEmail);
  // A switched-off employee is kept in the directory but treated as not being in it (admins
  // are never locked out this way)
  const isDisabledAccount = !!directoryEntry?.disabled && !isBuiltInAdmin;
  // Local development only (see devActAs.ts): a real admin may test as another employee
  const devActAsAllowed = DEV_ACT_AS && (isBuiltInAdmin || directoryEntry?.role === 'system_admin');
  const [devActAsId, setDevActAsIdState] = useState<string>(readDevActAs);
  const setDevActAsId = (id: string) => {
    writeDevActAs(id);
    setDevActAsIdState(id);
  };
  const devActingAs = devActAsAllowed && devActAsId ? employees.find(e => e.id === devActAsId && !e.disabled) : undefined;
  const linkedEmployee = devActingAs ?? (isDisabledAccount ? undefined : directoryEntry);
  const isLinkedAccount = !!linkedEmployee;
  // The server gives the role the same rights (lib/session.php)
  const isAdminLogin = devActingAs
    ? devActingAs.role === 'system_admin'
    : isBuiltInAdmin || linkedEmployee?.role === 'system_admin';
  // An admin account that is not in the directory yet still needs to get in to add people,
  // so it gets a temporary admin profile; other unlinked accounts are stopped in App
  const currentUser: UserPersona =
    linkedEmployee ??
    (isBuiltInAdmin
      ? {
          id: `account:${user.uid}`,
          name: signedInEmail,
          email: signedInEmail,
          departmentId: 'it',
          departmentName: 'Information Technology (เทคโนโลยีสารสนเทศ)',
          position: 'ผู้ดูแลระบบ',
          role: 'director',
          avatar: initialsAvatar(signedInEmail),
        }
      : NO_USER);
  const [activeTab, setActiveTab] = useState<string>('my_workspace');
  const [activeDeptFilter, setActiveDeptFilter] = useState<DepartmentId | null>(null);
  // Which progress updates this account has already seen (kept in this browser, per account)
  const [seenStatusUpdateKeys, setSeenStatusUpdateKeys] = usePersistentState<string[]>(
    `seenStatusUpdates:${signedInEmail}`,
    [],
    isArray
  );
  const [activeArticleId, setActiveArticleId] = useState<string | null>(null);
  const [fillingFormId, setFillingFormIdState] = useState<string | null>(null);
  const [resumingDraft, setResumingDraft] = useState<RequestDraft | null>(null);
  // Opening a form from the menu starts blank; closing a form forgets the draft it came from
  const setFillingFormId = (id: string | null) => {
    setResumingDraft(null);
    setFillingFormIdState(id);
  };
  const openDraft = (draft: RequestDraft) => {
    setResumingDraft(draft);
    setFillingFormIdState(draft.formId);
  };

  // Each person's drafts (the server sends only their own)
  const [draftRows, setDraftRows] = useDataCollection<RequestDraft>('requestDrafts', handleWriteError);
  const requestDrafts = useMemo(() => [...draftRows].sort((a, b) => b.savedAtMs - a.savedAtMs), [draftRows]);

  const saveRequestDraft = (
    form: Pick<MenuItemPermission, 'id' | 'menuName'>,
    title: string,
    state: unknown,
    draftId?: string
  ) => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const draft: RequestDraft = {
      id: draftId ?? `draft-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
      formId: form.id,
      formName: form.menuName,
      title: title.trim(),
      state: JSON.stringify(state),
      savedAt: `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
      savedAtMs: now.getTime(),
      createdBy: signedInEmail,
    };
    setDraftRows(prev => (prev.some(d => d.id === draft.id) ? prev.map(d => (d.id === draft.id ? draft : d)) : [draft, ...prev]));
    return draft.id;
  };
  const deleteRequestDraft = (id: string) => setDraftRows(prev => prev.filter(d => d.id !== id));

  const [formBuilder, setFormBuilder] = useState<{ deptId: DepartmentId; form: MenuItemPermission | null } | null>(
    null
  );
  // The server sends only the articles this person may read
  const [kbArticles, setKbArticles] = useDataCollection<KnowledgeArticle>(
    'kbArticles',
    handleWriteError
  );

  const [menuPermissions, setMenuPermissions, permissionsLoaded] = useDataCollection<MenuItemPermission>(
    'menuPermissions',
    handleWriteError
  );
  const [workflows, setWorkflows, workflowsLoaded] = useDataCollection<WorkflowDefinition>(
    'workflows',
    handleWriteError
  );
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>(INITIAL_WORKFLOWS[0].id);

  const [requests, setRequests, requestsLoaded] = useDataCollection<DocumentRequest>('requests', handleWriteError);
  // A refused first read is only logged, so nobody sees a warning on every sign-in
  const teamTasksLoadedRef = useRef(false);
  const [teamTasks, setTeamTasks, teamTasksLoaded] = useDataCollection<TeamTask>('teamTasks', error => {
    if (teamTasksLoadedRef.current) handleWriteError(error);
    else console.warn('teamTasks not readable:', error);
  });
  teamTasksLoadedRef.current = teamTasksLoaded;
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);

  const [emailNotifications, setEmailNotifications, notificationsLoaded] =
    useDataCollection<ActionEmailNotification>('notifications', handleWriteError);

  const dataReady =
    employeesLoaded && permissionsLoaded && workflowsLoaded && requestsLoaded && notificationsLoaded;

  // Empty data on a new server: the first admin sign-in fills it, once (a
  // marker row prevents re-seeding after data is cleaned up). Development gets sample
  // employees and requests; production only gets the standard IT forms and their flows.
  useEffect(() => {
    if (!isAdminLogin) return;
    seedCollectionsOnce(
      SEED_SAMPLE_DATA
        ? {
            employees: USER_PERSONAS,
            menuPermissions: INITIAL_MENU_PERMISSIONS,
            workflows: INITIAL_WORKFLOWS,
            requests: INITIAL_REQUESTS_RESOLVED,
            notifications: INITIAL_NOTIFICATIONS,
          }
        : {
            menuPermissions: INITIAL_MENU_PERMISSIONS,
            workflows: INITIAL_WORKFLOWS,
          }
    )
      // Built-in forms added after a project was first set up get their own one-time marker
      .then(() =>
        seedCollectionsOnce({ menuPermissions: [MEMO_FORM], workflows: [MEMO_WORKFLOW] }, MEMO_SEED_MARKER, 1000)
      )
      .then(() =>
        seedCollectionsOnce({ menuPermissions: [PO_FORM], workflows: [PO_WORKFLOW] }, PO_SEED_MARKER, 1200)
      )
      .then(() =>
        seedCollectionsOnce(
          { menuPermissions: [QUOTATION_FORM], workflows: [QUOTATION_WORKFLOW] },
          QUOTATION_SEED_MARKER,
          1300
        )
      )
      .then(() =>
        seedCollectionsOnce(
          { menuPermissions: [INCIDENT_FORM], workflows: [INCIDENT_WORKFLOW] },
          INCIDENT_SEED_MARKER,
          1400
        )
      )
      .then(() =>
        seedCollectionsOnce({ menuPermissions: [VENDOR_FORM], workflows: [VENDOR_WORKFLOW] }, VENDOR_SEED_MARKER, 1500)
      )
      // The Vendor flow agreed on 2026-12-25 (Compliance, two accounting steps) replaces the stored one, once
      .then(() => seedCollectionsOnce({ workflows: [VENDOR_WORKFLOW] }, VENDOR_FLOW_V2_MARKER, 1500))
      // The head step got its own check (slide 11)
      .then(() => seedCollectionsOnce({ workflows: [VENDOR_WORKFLOW] }, VENDOR_FLOW_V3_MARKER, 1500))
      .catch(handleWriteError);
  }, [isAdminLogin]);

  // The IT & Request Form waits for the directory, so its flow can point at the IT director
  useEffect(() => {
    if (!isAdminLogin || !employeesLoaded) return;
    seedCollectionsOnce(
      { menuPermissions: [IT_REQUEST_FORM], workflows: [buildItRequestWorkflow(employees)] },
      IT_REQUEST_SEED_MARKER,
      1100
    ).catch(handleWriteError);
  }, [isAdminLogin, employeesLoaded]);

  // ---- Employee Directory ----
  const departmentLabel = (deptId: DepartmentId) => {
    const dept = CORPORATE_DEPARTMENTS.find(d => d.id === deptId);
    return dept ? `${dept.nameEn} (${dept.nameTh})` : deptId;
  };

  const addEmployee = (employee: Omit<UserPersona, 'id' | 'avatar' | 'departmentName'>) => {
    const newEmployee: UserPersona = {
      ...employee,
      id: `emp-${Date.now()}`,
      avatar: initialsAvatar(employee.name),
      departmentName: departmentLabel(employee.departmentId),
    };
    setEmployees(prev => [...prev, newEmployee]);
  };

  // Takes the person out of the directory. Documents keep the names written on them.
  const deleteEmployee = (id: string) => {
    setEmployees(prev =>
      prev.filter(e => e.id !== id).map(e => (e.reportsToId === id ? { ...e, reportsToId: undefined } : e))
    );
  };

  const updateEmployee = (id: string, patch: Partial<Omit<UserPersona, 'id'>>) => {
    setEmployees(prev =>
      prev.map(e => {
        if (e.id !== id) return e;
        const next = { ...e, ...patch };
        if (patch.departmentId && patch.departmentId !== e.departmentId) {
          next.departmentName = departmentLabel(patch.departmentId);
        }
        if (patch.name && patch.name !== e.name && e.avatar.startsWith('data:image/svg')) {
          next.avatar = initialsAvatar(patch.name);
        }
        return next;
      })
    );
  };
  const [selectedNotificationId, setSelectedNotificationId] = useState<string | null>(null);

  const [isNewRequestModalOpen, setIsNewRequestModalOpen] = useState(false);
  const [selectedItRequestCategory, setSelectedItRequestCategory] = useState<ItRequestCategory>('system_access');

  const openNewRequestModal = (category?: ItRequestCategory) => {
    if (category) {
      setSelectedItRequestCategory(category);
    }
    setIsNewRequestModalOpen(true);
  };

  const [isEmailSimulatorModalOpen, setIsEmailSimulatorModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'warning' } | null>(null);

  const showToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // Check if current user has permission for a specific menu code
  const isMenuPermittedForUser = (menuCode: string): boolean => {
    if (isAdminRole(currentUser)) return true;
    const perm = menuPermissions.find(p => p.menuCode === menuCode);
    if (!perm) return true;
    return perm.allowedDepartments[currentUser.departmentId] ?? false;
  };

  const offeredForms = menuPermissions.filter(f => isOfferedForm(f) && isMenuPermittedForUser(f.menuCode));

  // Set which departments may use one or more forms (the access page shows its own feedback)
  const setFormsAccess = (changes: Record<string, Record<DepartmentId, boolean>>) => {
    setMenuPermissions(prev =>
      prev.map(form => (changes[form.id] ? { ...form, allowedDepartments: changes[form.id] } : form))
    );
  };

  // ---- Department-built forms ----
  const canManageForms = (deptId: DepartmentId) =>
    isAdminLogin || (isLinkedAccount && currentUser.departmentId === deptId);

  // ---- Knowledge Base (articles employees write) ----
  const canWriteArticles = isAdminLogin || isLinkedAccount;
  const canEditArticle = (article: KnowledgeArticle) =>
    !!article.createdBy && (isAdminLogin || article.createdBy.toLowerCase() === signedInEmail);
  // An article limited to one department is shown to its members, its author and admins only
  const canReadArticle = (article: KnowledgeArticle) =>
    article.visibility !== 'department' ||
    isAdminLogin ||
    (!!article.createdBy && article.createdBy.toLowerCase() === signedInEmail) ||
    (article.sharedWith ?? []).includes(signedInEmail) ||
    (isLinkedAccount && currentUser.departmentId === article.visibleDepartmentId);
  const knowledgeArticles = useMemo(
    () => kbArticles.filter(canReadArticle),
    [kbArticles, isAdminLogin, signedInEmail, isLinkedAccount, currentUser.departmentId]
  );

  const saveArticle = async (input: KnowledgeArticleInput, existingId?: string): Promise<string | null> => {
    const existing = existingId ? kbArticles.find(a => a.id === existingId) : undefined;
    // The id comes first: each uploaded file records which article it belongs to
    const articleId = existing?.id ?? `kb-${Date.now().toString(36)}`;
    let uploaded: KbAttachment[];
    try {
      uploaded = await Promise.all(
        input.newFiles.map(async (file, i) => {
          const saved = await uploadKbFile(file, signedInEmail, articleId);
          const read = input.newFileTexts?.[i];
          // What the AI reads of the file goes with the article (the server reads it for the Teams bot too)
          return read
            ? { ...saved, textStatus: read.status, ...(read.text ? { text: read.text } : {}), ...(read.cut ? { textCut: true } : {}) }
            : saved;
        })
      );
    } catch (error) {
      handleWriteError(error);
      return null;
    }
    const removed = (existing?.attachments ?? []).filter(a => !input.keptAttachments.some(k => k.id === a.id));
    const body = input.body.trim();
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const article: KnowledgeArticle = {
      id: articleId,
      title: input.title.trim(),
      summary: input.summary.trim(),
      departmentId: input.departmentId,
      tags: input.tags,
      visibility: input.visibility,
      // Limited to the author's own department, which stays the same when someone else edits it
      ...(input.visibility === 'department'
        ? {
            visibleDepartmentId: existing?.visibleDepartmentId ?? currentUser.departmentId,
            ...(input.sharedWith.length
              ? { sharedWith: [...new Set(input.sharedWith.map(e => e.trim().toLowerCase()))] }
              : {}),
          }
        : {}),
      updatedAt: `${pad(today.getDate())}.${pad(today.getMonth() + 1)}.${today.getFullYear()}`,
      // Thai has no spaces between words, so estimate from characters (~500 per minute)
      readMinutes: Math.max(1, Math.round(body.length / 500)),
      sections: [],
      body,
      content: input.content,
      attachments: [...input.keptAttachments, ...uploaded],
      createdBy: existing?.createdBy ?? signedInEmail,
      authorName: existing?.authorName ?? currentUser.name,
    };
    setKbArticles(prev => (existing ? prev.map(a => (a.id === article.id ? article : a)) : [article, ...prev]));
    deleteKbFiles(removed).catch(handleWriteError);
    showToast(existing ? 'บันทึกบทความแล้ว' : 'เพิ่มบทความแล้ว', 'success');
    return article.id;
  };

  const deleteArticle = async (id: string) => {
    const article = kbArticles.find(a => a.id === id);
    if (!article) return;
    setKbArticles(prev => prev.filter(a => a.id !== id));
    if (activeArticleId === id) setActiveArticleId(null);
    await deleteKbFiles(article.attachments ?? []).catch(handleWriteError);
    showToast(`ลบบทความ "${article.title}" แล้ว`, 'info');
  };

  const canEditForm = (form: MenuItemPermission) =>
    !!form.fields && (isAdminLogin || form.createdBy?.toLowerCase() === signedInEmail);

  const saveCustomForm = (deptId: DepartmentId, input: CustomFormInput, existingId?: string) => {
    const existing = existingId ? menuPermissions.find(f => f.id === existingId) : undefined;
    const formId = existing?.id ?? `form-${deptId}-${Date.now().toString(36)}`;
    const workflowId = existing?.workflowId ?? `wf-${formId}`;
    const createdBy = existing?.createdBy ?? signedInEmail;

    // Next free code for this department, e.g. HR-FORM-01
    let menuCode = existing?.menuCode;
    if (!menuCode) {
      const prefix = FORM_CODE_PREFIX[deptId];
      let n = menuPermissions.filter(f => f.ownerDepartmentId === deptId).length + 1;
      while (menuPermissions.some(f => f.menuCode === `${prefix}-FORM-${String(n).padStart(2, '0')}`)) n++;
      menuCode = `${prefix}-FORM-${String(n).padStart(2, '0')}`;
    }

    const allowedDepartments =
      input.audience === 'custom' && existing
        ? existing.allowedDepartments
        : (Object.fromEntries(
            // 'own' is the department of whoever is saving the form
            CORPORATE_DEPARTMENTS.map(d => [d.id, input.audience === 'all' || d.id === currentUser.departmentId])
          ) as Record<DepartmentId, boolean>);

    const form: MenuItemPermission = {
      id: formId,
      menuCode,
      menuName: input.name,
      category: 'แบบฟอร์มกลาง',
      ownerDepartmentId: deptId,
      allowedDepartments,
      description: input.description,
      fields: input.fields,
      workflowId,
      // Once a form has a prefix it keeps it
      ...(existing?.docPrefix || input.docPrefix ? { docPrefix: existing?.docPrefix || input.docPrefix } : {}),
      ...(input.requesterAddsSteps ? { requesterAddsSteps: true } : {}),
      createdBy,
    };

    const workflow: WorkflowDefinition = {
      id: workflowId,
      formId,
      formTitle: input.name,
      departmentId: deptId,
      description: input.description,
      itilCategory: 'service_request',
      createdBy,
      steps: [
        {
          id: `${workflowId}-requester`,
          stepIndex: 0,
          title: 'ผู้ยื่นคำร้อง',
          roleName: 'ผู้ยื่นคำขอ',
          approverType: 'requester',
          sendEmailNotification: true,
          slaHours: 0,
        },
        ...input.steps.map((step, idx) => ({
          id: step.id,
          stepIndex: idx + 1,
          title: step.title,
          roleName: step.title,
          approverType: step.approverType,
          approverEmployeeId: step.approverType === 'employee' ? step.approverEmployeeId : undefined,
          sendEmailNotification: true,
          slaHours: 24,
        })),
      ],
    };

    setMenuPermissions(prev => (existing ? prev.map(f => (f.id === formId ? form : f)) : [...prev, form]));
    setWorkflows(prev =>
      prev.some(w => w.id === workflowId) ? prev.map(w => (w.id === workflowId ? workflow : w)) : [...prev, workflow]
    );
    showToast(existing ? `บันทึกแบบฟอร์ม "${input.name}" แล้ว` : `สร้างแบบฟอร์ม "${input.name}" แล้ว`, 'success');
  };

  const deleteCustomForm = (formId: string) => {
    const form = menuPermissions.find(f => f.id === formId);
    if (!form) return;
    setMenuPermissions(prev => prev.filter(f => f.id !== formId));
    if (form.workflowId) setWorkflows(prev => prev.filter(w => w.id !== form.workflowId));
    showToast(`ลบแบบฟอร์ม "${form.menuName}" แล้ว`, 'info');
  };

  // Active workflow
  const activeWorkflow = useMemo(() => {
    return workflows.find(w => w.id === selectedWorkflowId) || workflows[0];
  }, [workflows, selectedWorkflowId]);

  // Update step in workflow builder
  const updateWorkflowStep = (stepId: string, patch: Partial<ApprovalStepConfig>) => {
    setWorkflows(prev =>
      prev.map(wf => {
        if (wf.id === selectedWorkflowId) {
          return {
            ...wf,
            steps: wf.steps.map(step => (step.id === stepId ? { ...step, ...patch } : step)),
          };
        }
        return wf;
      })
    );
  };

  // Add step to workflow
  const addWorkflowStep = (afterIndex: number) => {
    setWorkflows(prev =>
      prev.map(wf => {
        if (wf.id === selectedWorkflowId) {
          const newSteps = [...wf.steps];
          const newStep: ApprovalStepConfig = {
            id: `step-custom-${Date.now()}`,
            stepIndex: afterIndex + 1,
            title: 'ขั้นตอนอนุมัติเพิ่มเติม',
            roleName: 'ผู้บังคับบัญชาของผู้ยื่น',
            approverType: 'reports_to',
            sendEmailNotification: true,
            slaHours: 24,
          };
          newSteps.splice(afterIndex + 1, 0, newStep);
          // Reindex
          const reindexed = newSteps.map((s, idx) => ({ ...s, stepIndex: idx }));
          return { ...wf, steps: reindexed };
        }
        return wf;
      })
    );
    showToast('เพิ่มขั้นตอนสายการอนุมัติแล้ว', 'success');
  };

  // Remove step
  const removeWorkflowStep = (stepId: string) => {
    setWorkflows(prev =>
      prev.map(wf => {
        if (wf.id === selectedWorkflowId) {
          if (wf.steps.length <= 2) {
            showToast('สายการอนุมัติต้องมีอย่างน้อย 2 ขั้นตอน (ผู้ยื่นและผู้อนุมัติ)', 'warning');
            return wf;
          }
          const filtered = wf.steps.filter(s => s.id !== stepId);
          const reindexed = filtered.map((s, idx) => ({ ...s, stepIndex: idx }));
          return { ...wf, steps: reindexed };
        }
        return wf;
      })
    );
    showToast('ลบขั้นตอนการอนุมัติแล้ว', 'info');
  };

  // Move step up or down
  const moveWorkflowStep = (stepId: string, direction: 'up' | 'down') => {
    setWorkflows(prev =>
      prev.map(wf => {
        if (wf.id === selectedWorkflowId) {
          const index = wf.steps.findIndex(s => s.id === stepId);
          if (index < 0) return wf;
          if (direction === 'up' && index <= 1) return wf; // don't move above creator
          if (direction === 'down' && index >= wf.steps.length - 1) return wf;

          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          const newSteps = [...wf.steps];
          const [moved] = newSteps.splice(index, 1);
          newSteps.splice(targetIndex, 0, moved);

          const reindexed = newSteps.map((s, idx) => ({ ...s, stepIndex: idx }));
          return { ...wf, steps: reindexed };
        }
        return wf;
      })
    );
  };

  const saveWorkflowChanges = () => {
    showToast('บันทึกการตั้งค่าสายการอนุมัติและระบบแจ้งเตือนอีเมลเรียบร้อยแล้ว', 'success');
  };

  // Create new request
  const createNewRequest = (
    newReq: Partial<DocumentRequest>,
    pickedApprovers: Record<string, string> = {},
    addedSteps: AddedStep[] = []
  ): DocumentRequest => {
    const matchedWf = workflows.find(w => w.id === (newReq.workflowId || 'wf-procure')) || workflows[0];
    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    // Next number in this year's sequence for the form, e.g. MEMO-2026-00007 (see requestNumbering)
    const requestForm = menuPermissions.find(f => f.id === newReq.formId);
    const requestCode = nextRequestCodeFor(
      requestForm,
      requests.map(r => r.code),
      now
    );
    // A memo gets its date here, at the moment it is sent; its "ที่" is the request number
    const memo: MemoData | undefined = newReq.memo && {
      ...newReq.memo,
      date: thaiDate(now),
      docNo: requestCode,
    };

    const itRequest = newReq.itRequest;
    // A P&O JRF takes the request's number as its reference, and today's date
    const poRequest: PoRequestData | undefined = newReq.poRequest && {
      ...newReq.poRequest,
      refNo: requestCode,
      requestDate: thaiDate(now),
    };
    // A quotation takes the request's number and today's date, written out in full
    const quotation: QuotationData | undefined = newReq.quotation && {
      ...newReq.quotation,
      docNo: requestCode,
      date: longThaiDate(now),
    };
    // A Vendor Master Request takes the request's number and today's date
    const vendorMaster: VendorMasterData | undefined = newReq.vendorMaster && {
      ...newReq.vendorMaster,
      docNo: requestCode,
      date: thaiDate(now),
    };

    // Steps the requester added run after the form's own, each by the employee they chose
    const stepConfigs: ApprovalStepConfig[] = [
      ...matchedWf.steps,
      ...addedSteps.map((added, i) => ({
        id: `${matchedWf.id}-added-${i + 1}`,
        stepIndex: matchedWf.steps.length + i,
        title: added.title,
        roleName: added.title,
        approverType: 'employee' as const,
        approverEmployeeId: added.employeeId,
        sendEmailNotification: true,
        slaHours: 24,
      })),
    ];

    // Generate initial audit entries from workflow steps
    const auditSteps: ApprovalAuditEntry[] = stepConfigs.map((s, idx) => {
      if (idx === 0) {
        return {
          stepIndex: 0,
          stepTitle: s.title,
          approverName: currentUser.name,
          approverRole: currentUser.position,
          approverEmail: currentUser.email,
          status: 'approved',
          timestamp: dateStr,
          comment: 'ส่งคำร้องขอผ่านระบบ DeskOS เรียบร้อยแล้ว',
          digitalSignatureHash: `DIGI-SIGN-CREATED-${Date.now()}-AUTH`,
        };
      }
      // Approvers come from the Employee Directory, resolved for this requester at submission;
      // a step whose approver the requester picks is treated as that specific employee
      const picked = s.approverType === 'requester_picks' ? pickedApprovers[s.id] : undefined;
      return {
        stepIndex: idx,
        stepTitle: s.title,
        ...approverFields(
          picked ? { ...s, approverType: 'employee', approverEmployeeId: picked } : s,
          currentUser.id,
          employees
        ),
        status: idx === 1 ? 'pending' : 'waiting',
      };
    });

    const doc: DocumentRequest = {
      id: `req-${Date.now()}`,
      code: requestCode,
      title: itRequest
        ? itRequestTitle(itRequest)
        : quotation
          ? quotationTitle(quotation)
          : vendorMaster
            ? vendorTitle(vendorMaster)
            : newReq.title || 'คำร้องขอใช้บริการทั่วไป',
      category: newReq.category || matchedWf.formTitle,
      departmentId: newReq.departmentId || 'it',
      itilCategory: newReq.itilCategory || 'service_request',
      requestorId: currentUser.id,
      requestorName: currentUser.name,
      requestorEmail: currentUser.email,
      requestorDepartment: currentUser.departmentName,
      createdAt: dateStr,
      updatedAt: dateStr,
      status: 'in_review',
      amount: newReq.amount,
      urgency: newReq.urgency || 'medium',
      // Impact, priority (P1-P4) and assignee are IT service-desk fields; other forms leave them empty
      impact: newReq.impact,
      priority: newReq.priority,
      assignedTo: newReq.assignedTo,
      details: memo
        ? memoDetails(memo)
        : itRequest
          ? itRequestDetails(itRequest)
          : poRequest
            ? poDetails(poRequest)
            : quotation
              ? quotationDetails(quotation)
              : vendorMaster
                ? vendorDetails(vendorMaster)
                : newReq.details || '',
      attachments: newReq.attachments || [],
      formId: newReq.formId,
      ticketCategory: newReq.ticketCategory,
      answers: memo
        ? memoAnswers(memo)
        : itRequest
          ? itRequestAnswers(itRequest)
          : poRequest
            ? poAnswers(poRequest)
            : quotation
              ? quotationAnswers(quotation)
              : vendorMaster
                ? vendorAnswers(vendorMaster)
                : newReq.answers,
      memo,
      itRequest,
      poRequest,
      quotation,
      vendorMaster,
      workflowId: matchedWf.id,
      currentStepIndex: 1, // Next approver
      steps: auditSteps,
    };

    setRequests(prev => [doc, ...prev]);

    // Notify the next approver
    const nextStepConfig = stepConfigs[1];
    const nextApprover = auditSteps[1];
    if (nextStepConfig && nextStepConfig.sendEmailNotification && nextApprover?.approverEmail) {
      const emailNotif: ActionEmailNotification = {
        id: `email-${Date.now()}`,
        requestId: doc.id,
        requestCode: doc.code,
        requestTitle: doc.title,
        recipientEmail: nextApprover.approverEmail,
        recipientName: nextApprover.approverName,
        senderName: `${currentUser.name} (${currentUser.departmentName})`,
        stepTitle: nextStepConfig.title,
        createdAt: dateStr,
        read: false,
        amount: doc.amount,
      };
      setEmailNotifications(prev => [emailNotif, ...prev]);
    }

    showToast(
      doc.itilCategory === 'incident'
        ? `บันทึก ${doc.code} แล้ว — แจ้งผู้ดำเนินการลำดับถัดไปในระบบแล้ว`
        : `สร้างคำร้อง ${doc.code} สำเร็จ — แจ้งเตือนผู้อนุมัติลำดับถัดไปในระบบแล้ว`,
      'success'
    );
    return doc;
  };

  // Mark the approval alerts already sent for this request as handled, so the bell clears
  // no matter where the decision was made (request window or email preview)
  const closeOpenNotifications = (requestId: string, action: 'approved' | 'rejected' | 'forwarded') => {
    const openIds = emailNotifications.filter(n => n.requestId === requestId && !n.actionTaken).map(n => n.id);
    if (openIds.length === 0) return;
    setEmailNotifications(prev =>
      prev.map(n => (openIds.includes(n.id) ? { ...n, read: true, actionTaken: action } : n))
    );
  };

  // Approve a request
  const approveRequest = (
    requestId: string,
    comment: string = 'เห็นชอบอนุมัติตามระเบียบ',
    record?: Pick<ItRequestData, 'work'> | Pick<ItRequestData, 'acceptance'>,
    vendorRecord?: Partial<VendorMasterData>
  ) => {
    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    // Captured before the next step's alert is added below
    closeOpenNotifications(requestId, 'approved');

    setRequests(prev =>
      prev.map(req => {
        if (req.id !== requestId) return req;

        const currentStep = req.currentStepIndex;
        const totalSteps = req.steps.length;
        // The next step that still needs someone: a "check once" step already signed is skipped
        // (only when the request has the flow's steps: one made on an older flow keeps the plain rules)
        const flowSteps = workflows.find(w => w.id === req.workflowId)?.steps;
        const wfSteps = stepsMatchFlow(req.steps, flowSteps) ? flowSteps : undefined;
        const next = nextStepIndex(req.steps, wfSteps, currentStep);

        const updatedSteps = req.steps.map((st, idx) => {
          if (idx === currentStep) {
            return {
              ...st,
              status: 'approved' as const,
              approverName: currentUser.name,
              approverRole: currentUser.position,
              approverEmail: currentUser.email,
              timestamp: dateStr,
              comment: comment || 'อนุมัติเรียบร้อย',
              digitalSignatureHash: `DIGI-STAMP-${Date.now()}-APPROVED-${currentUser.id}`,
            };
          }
          if (idx === next) {
            return {
              ...st,
              status: 'pending' as const,
            };
          }
          return st;
        });

        const isFinalStep = next >= totalSteps;
        const newStatus = isFinalStep ? ('approved' as const) : ('in_review' as const);

        // Alert the next approver, unless that step has email notification switched off
        const nextStepConfig = flowSteps?.[next];
        const notifyNext = nextStepConfig?.sendEmailNotification ?? true;
        if (!isFinalStep && notifyNext && updatedSteps[next]?.approverEmail) {
          const nextAudit = updatedSteps[next];
          const newNotif: ActionEmailNotification = {
            id: `email-${Date.now()}`,
            requestId: req.id,
            requestCode: req.code,
            requestTitle: req.title,
            recipientEmail: nextAudit.approverEmail,
            recipientName: nextAudit.approverName,
            senderName: `ระบบเอกสารภายในองค์กร DeskOS (ส่งต่อจาก ${currentUser.name})`,
            stepTitle: nextAudit.stepTitle,
            createdAt: dateStr,
            read: false,
            amount: req.amount,
          };
          setEmailNotifications(n => [newNotif, ...n]);
        }

        // What the person acting recorded (IT work, acceptance) is kept with the form's data
        const itRequest = req.itRequest && record ? { ...req.itRequest, ...record } : req.itRequest;
        const vendorMaster =
          req.vendorMaster && vendorRecord ? { ...req.vendorMaster, ...vendorRecord } : req.vendorMaster;
        // A Vendor Code reaches the requester only with the final approval
        const vendorCode = isFinalStep && vendorMaster ? vendorCodeOf(vendorMaster) : '';

        // Fully approved: tell the requester (unless they approved the last step themselves)
        if (isFinalStep && req.requestorEmail && req.requestorEmail !== currentUser.email) {
          const doneNotif: ActionEmailNotification = {
            id: `email-done-${req.id}-${Date.now()}`,
            kind: 'completed',
            requestId: req.id,
            requestCode: req.code,
            requestTitle: req.title,
            recipientEmail: req.requestorEmail,
            recipientName: req.requestorName,
            senderName: `ระบบเอกสารภายในองค์กร DeskOS (อนุมัติขั้นสุดท้ายโดย ${currentUser.name})`,
            stepTitle: vendorCode ? `อนุมัติเรียบร้อย · Vendor Code: ${vendorCode}` : 'อนุมัติเรียบร้อย',
            createdAt: dateStr,
            read: false,
            amount: req.amount,
          };
          setEmailNotifications(n => [doneNotif, ...n]);
        }

        return {
          ...req,
          ...(itRequest && record
            ? { itRequest, details: itRequestDetails(itRequest), answers: itRequestAnswers(itRequest) }
            : {}),
          ...(vendorMaster && vendorRecord
            ? {
                vendorMaster,
                details: vendorDetails(vendorMaster, isFinalStep),
                answers: vendorAnswers(vendorMaster, isFinalStep),
              }
            : {}),
          status: newStatus,
          currentStepIndex: isFinalStep ? currentStep : next,
          updatedAt: dateStr,
          steps: updatedSteps,
        };
      })
    );

    showToast(record || vendorRecord ? 'บันทึกและส่งต่อเรียบร้อยแล้ว' : `ประทับตราอนุมัติเอกสารเรียบร้อยแล้ว`, 'success');
  };

  // Hand the current step to someone else (Ticket Request: Assign / ส่งต่อ). The step keeps its
  // title and place in the order; who it waits on changes, and the hand-over is kept in history.
  const forwardRequest = (requestId: string, toEmployeeId: string, reason: string) => {
    const req = requests.find(r => r.id === requestId);
    const to = employees.find(e => e.id === toEmployeeId);
    if (!req || !to) return;
    const step = req.steps[req.currentStepIndex];
    if (!step || step.status !== 'pending') return;
    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    closeOpenNotifications(requestId, 'forwarded');
    const forward = {
      fromName: currentUser.name,
      fromEmail: currentUser.email,
      toName: to.name,
      toEmail: to.email,
      reason,
      at: dateStr,
    };
    setRequests(prev =>
      prev.map(r => {
        if (r.id !== requestId) return r;
        const steps = r.steps.map((st, idx) => {
          if (idx !== r.currentStepIndex) return st;
          // A step open to a whole department now belongs to the one person it was given to
          const { approverDepartmentId: _dept, ...rest } = st;
          return {
            ...rest,
            approverName: to.name,
            approverRole: to.position,
            approverEmail: to.email,
            forwards: [...(st.forwards ?? []), forward],
          };
        });
        return { ...r, steps, updatedAt: dateStr };
      })
    );
    const notif: ActionEmailNotification = {
      id: `email-fwd-${Date.now()}`,
      requestId: req.id,
      requestCode: req.code,
      requestTitle: req.title,
      recipientEmail: to.email,
      recipientName: to.name,
      senderName: `ระบบเอกสารภายในองค์กร DeskOS (ส่งต่อจาก ${currentUser.name})`,
      stepTitle: step.stepTitle,
      createdAt: dateStr,
      read: false,
      amount: req.amount,
    };
    setEmailNotifications(n => [notif, ...n]);
    showToast(`ส่งต่อให้ ${to.name} แล้ว`, 'success');
  };

  // Reject / Return request
  const rejectRequest = (requestId: string, reason: string, vendorRecord?: Partial<VendorMasterData>) => {
    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    closeOpenNotifications(requestId, 'rejected');

    setRequests(prev =>
      prev.map(req => {
        if (req.id !== requestId) return req;

        const currentStep = req.currentStepIndex;
        const updatedSteps = req.steps.map((st, idx) => {
          if (idx === currentStep) {
            return {
              ...st,
              status: 'rejected' as const,
              approverName: currentUser.name,
              approverRole: currentUser.position,
              approverEmail: currentUser.email,
              timestamp: dateStr,
              comment: `ตีกลับ: ${reason}`,
              digitalSignatureHash: `DIGI-REJECT-${Date.now()}`,
            };
          }
          return st;
        });

        return {
          ...req,
          ...(req.vendorMaster && vendorRecord ? { vendorMaster: { ...req.vendorMaster, ...vendorRecord } } : {}),
          status: 'returned' as const,
          updatedAt: dateStr,
          steps: updatedSteps,
        };
      })
    );

    showToast(`ส่งคืน/ตีกลับเอกสารถึงผู้ยื่นคำร้องพร้อมระบุเหตุผลแล้ว`, 'warning');
  };

  // Back to an earlier approver (head of accounting → maker) instead of to the requester
  const returnToStep = (requestId: string, toTask: StepTask, reason: string) => {
    const req = requests.find(r => r.id === requestId);
    if (!req) return;
    const to = req.steps.findIndex(s => s.task === toTask);
    if (to < 0 || to >= req.currentStepIndex) return;
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${p(now.getDate())}.${p(now.getMonth() + 1)}.${now.getFullYear()} ${p(now.getHours())}:${p(now.getMinutes())}`;
    closeOpenNotifications(requestId, 'rejected');
    const steps = stepsForReturnToStep(req.steps, req.currentStepIndex, to, reason);
    setRequests(prev =>
      prev.map(r => (r.id === requestId ? { ...r, status: 'in_review' as const, currentStepIndex: to, updatedAt: dateStr, steps } : r))
    );
    if (steps[to].approverEmail) {
      setEmailNotifications(prev => [
        {
          id: `email-${Date.now()}`,
          requestId: req.id,
          requestCode: req.code,
          requestTitle: req.title,
          recipientEmail: steps[to].approverEmail,
          recipientName: steps[to].approverName,
          senderName: `${currentUser.name} (ส่งกลับให้แก้ไข)`,
          stepTitle: steps[to].stepTitle,
          createdAt: dateStr,
          read: false,
          amount: req.amount,
        },
        ...prev,
      ]);
    }
    showToast(`ส่งคำร้อง ${req.code} กลับไปที่ขั้น "${steps[to].stepTitle}" แล้ว`, 'success');
  };

  // Turn a request down for good: unlike rejectRequest it does not go back to the requester
  const declineRequest = (requestId: string, reason: string) => {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${p(now.getDate())}.${p(now.getMonth() + 1)}.${now.getFullYear()} ${p(now.getHours())}:${p(now.getMinutes())}`;
    closeOpenNotifications(requestId, 'rejected');
    setRequests(prev =>
      prev.map(req =>
        req.id !== requestId
          ? req
          : {
              ...req,
              status: 'rejected' as const,
              updatedAt: dateStr,
              steps: req.steps.map((st, idx) =>
                idx === req.currentStepIndex
                  ? {
                      ...st,
                      status: 'rejected' as const,
                      approverName: currentUser.name,
                      approverRole: currentUser.position,
                      approverEmail: currentUser.email,
                      timestamp: dateStr,
                      comment: `ไม่อนุมัติ: ${reason}`,
                      digitalSignatureHash: `DIGI-DECLINE-${Date.now()}`,
                    }
                  : st
              ),
            }
      )
    );
    showToast('บันทึกผล "ไม่อนุมัติ" และปิดคำร้องแล้ว', 'warning');
  };

  const resubmitRequest = (
    requestId: string,
    input: ResubmitInput
  ) => {
    const req = requests.find(r => r.id === requestId);
    if (!req || req.status !== 'returned') return;
    const returnedAt = req.steps.findIndex(s => s.status === 'rejected');
    if (returnedAt < 0) return;

    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const resubmitNote = `ส่งใหม่ ${dateStr}${input.note ? `: ${input.note}` : ''}`;
    const detailsChanged = input.details !== req.details;
    // Back to the step that sent it, or to step 1 when the flow asks for it (stepFlow.ts)
    const found = workflows.find(w => w.id === req.workflowId);
    // A request made on an older version of the flow goes back to the step that sent it, as before
    const wf = found && stepsMatchFlow(req.steps, found.steps) ? found : undefined;
    const start = resubmitStartIndex(wf, returnedAt);
    const resubmittedSteps = stepsForResubmit(req.steps, wf?.steps, start, returnedAt, idx =>
      // A person the requester picked on the form is not looked up again
      wf?.steps[idx]?.approverType === 'requester_picks' ? {} : approverFields(wf?.steps[idx], req.requestorId, employees)
    ).map((s, idx) => (idx === 0 ? { ...s, comment: s.comment ? `${s.comment}\n${resubmitNote}` : resubmitNote } : s));
    const startStep = resubmittedSteps[start];

    setRequests(prev =>
      prev.map(r => {
        if (r.id !== requestId) return r;
        // A memo is edited field by field; its number and date stay as first issued
        const memo = r.memo && input.memo ? { ...r.memo, ...input.memo } : r.memo;
        // On an IT & Request Form the details box edits the symptom; the rest stays as filled in
        const itRequest = r.itRequest && { ...r.itRequest, symptom: input.details };
        // On a P&O JRF it edits the description of the request
        const poRequest = r.poRequest && { ...r.poRequest, description: input.details };
        // On a quotation it edits the cover (ความคุ้มครอง)
        const quotation = r.quotation && { ...r.quotation, coverage: input.details };
        // A Vendor Master Request comes back from its own form, files included
        const vendorMaster =
          r.vendorMaster && (input.vendor ? vendorResubmitted(r.vendorMaster, input.vendor.fields) : r.vendorMaster);
        return {
          ...r,
          ...(input.vendor ? { attachments: input.vendor.attachments } : {}),
          title: itRequest
            ? itRequestTitle(itRequest)
            : quotation
              ? quotationTitle(quotation)
              : vendorMaster
                ? vendorTitle(vendorMaster)
                : input.title,
          memo,
          itRequest,
          poRequest,
          quotation,
          vendorMaster,
          details: memo
            ? memoDetails(memo)
            : itRequest
              ? itRequestDetails(itRequest)
              : poRequest
                ? poDetails(poRequest)
                : quotation
                  ? quotationDetails(quotation)
                  : vendorMaster
                    ? vendorDetails(vendorMaster, false)
                    : input.details,
          // Answers of a built form are shown from `details`; drop the old copy once it is edited
          answers: memo
            ? memoAnswers(memo)
            : itRequest
              ? itRequestAnswers(itRequest)
              : poRequest
                ? poAnswers(poRequest)
                : quotation
                  ? quotationAnswers(quotation)
                  : vendorMaster
                    ? vendorAnswers(vendorMaster, false)
                  : detailsChanged
                  ? undefined
                  : r.answers,
          status: 'in_review' as const,
          currentStepIndex: start,
          updatedAt: dateStr,
          steps: resubmittedSteps,
        };
      })
    );

    if (startStep.approverEmail) {
      setEmailNotifications(prev => [
        {
          id: `email-${Date.now()}`,
          requestId: req.id,
          requestCode: req.code,
          requestTitle: input.title,
          recipientEmail: startStep.approverEmail,
          recipientName: startStep.approverName,
          senderName: `${currentUser.name} (ส่งใหม่หลังแก้ไข)`,
          stepTitle: startStep.stepTitle,
          createdAt: dateStr,
          read: false,
          amount: req.amount,
        },
        ...prev,
      ]);
    }
    showToast(`ส่งคำร้อง ${req.code} กลับไปที่ขั้น "${startStep.stepTitle}" แล้ว`, 'success');
  };

  // Approve or return straight from the approval email preview
  const executeEmailAction = (notificationId: string, action: 'approved' | 'rejected', comment?: string) => {
    const notif = emailNotifications.find(n => n.id === notificationId);
    if (!notif) return;

    if (action === 'approved') {
      // A step with its own panel (Compliance, SunSystems, IT work) is decided in the request window
      const req = requests.find(r => r.id === notif.requestId);
      if (!oneClickAllowed(req?.steps[req.currentStepIndex])) {
        showToast('ขั้นนี้ต้องกรอกข้อมูลในหน้าคำร้อง กรุณาเปิดคำร้องเพื่อดำเนินการ', 'warning');
        return;
      }
      approveRequest(notif.requestId, comment || 'อนุมัติผ่าน One-Click Email Action');
    } else {
      rejectRequest(notif.requestId, comment || 'ตีกลับเอกสารผ่าน One-Click Email Action');
    }

    setEmailNotifications(prev =>
      prev.map(n => (n.id === notificationId ? { ...n, read: true, actionTaken: action } : n))
    );
  };

  const activeRequest = useMemo(() => {
    return requests.find(r => r.id === activeRequestId) || null;
  }, [requests, activeRequestId]);

  // ---- Role-based visibility ----
  const isSystemAdmin = isAdminRole(currentUser);
  const canApprove = currentUser.role !== 'employee';

  // Approvers are real employees from the directory, so a step belongs to whoever's email it carries
  const isMine = (email: string) => isSystemAdmin || (!!email && email === currentUser.email);
  // Approving stamps the step with the approver's name, so only the person named on the step may
  // do it; ผู้บริหาร see every request but cannot act for others. Only a system admin (ADMIN_EMAILS
  // or the ผู้ดูแลระบบ role) may act in someone's place, and the step then records the admin.
  const mayActFor = (email: string) => isAdminLogin || (!!email && email === currentUser.email);

  const canActOnRequest = (request: DocumentRequest): boolean => {
    if (request.status !== 'in_review' && request.status !== 'pending') return false;
    const step = request.steps[request.currentStepIndex];
    if (!step || step.status !== 'pending') return false;
    // Slide 16: nobody decides a step of their own Vendor request
    if (vendorSelfApproval(request, currentUser.email)) return false;
    if (mayActFor(step.approverEmail)) return true;
    // A step open to a whole department belongs to any of its members
    return isLinkedAccount && !!step.approverDepartmentId && step.approverDepartmentId === currentUser.departmentId;
  };

  // Only on forms where the requester picks who handles each step (Ticket Request): there the
  // handler may pass the work on. Approval forms (memo, JRF, IT form) keep their approvers.
  const canForwardRequest = (request: DocumentRequest): boolean => {
    if (!canActOnRequest(request)) return false;
    const form = menuPermissions.find(f => f.id === request.formId);
    return !!form?.requesterAddsSteps && !form.template;
  };

  const boardStamp = () => {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(now.getDate())}.${p(now.getMonth() + 1)}.${now.getFullYear()} ${p(now.getHours())}:${p(now.getMinutes())}`;
  };
  const progressEntry = (text: string, extra: Partial<ProgressUpdate> = {}): ProgressUpdate => ({
    id: `pu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    by: currentUser.name,
    byEmail: signedInEmail,
    at: boardStamp(),
    ...extra,
  });

  // Work board (หน่วยงาน page): the team that handles an open request moves it between columns
  const canMoveWork = (request: DocumentRequest): boolean => {
    if (!isOpenRequest(request)) return false;
    if (isSystemAdmin || canActOnRequest(request)) return true;
    return isLinkedAccount && handledBy(request, currentUser.departmentId, departmentsByEmail(employees));
  };
  const setWorkStatus = (requestId: string, status: WorkStatus) => {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${p(now.getDate())}.${p(now.getMonth() + 1)}.${now.getFullYear()} ${p(now.getHours())}:${p(now.getMinutes())}`;
    setRequests(prev =>
      prev.map(r =>
        r.id === requestId
          ? {
              ...r,
              workStatus: status,
              workStatusBy: currentUser.name,
              workStatusAt: stamp,
              progressUpdates: [...(r.progressUpdates ?? []), progressEntry(`ย้ายไป "${workLabel(status)}"`, { system: true })],
            }
          : r
      )
    );
    showToast(`ย้ายไป "${workLabel(status)}" แล้ว`, 'success');
  };

  // Tasks added by hand to a department's board: its members (and admins) add and move them;
  // whoever added one (or an admin) deletes it
  const canAddTeamTask = (deptId: DepartmentId) => isAdminLogin || (isLinkedAccount && currentUser.departmentId === deptId);
  const canEditTeamTask = (task: TeamTask) => canAddTeamTask(task.departmentId);
  const canDeleteTeamTask = (task: TeamTask) => isAdminLogin || task.createdBy === signedInEmail;
  const saveTeamTask: AppContextType['saveTeamTask'] = (input, existingId) => {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${p(now.getDate())}.${p(now.getMonth() + 1)}.${now.getFullYear()} ${p(now.getHours())}:${p(now.getMinutes())}`;
    // The people on it, in the order picked; emails not in the Employee Directory are dropped
    const people = (input.assigneeEmails ?? (input.assigneeEmail ? [input.assigneeEmail] : []))
      .map(email => employees.find(e => e.email.toLowerCase() === email.toLowerCase()))
      .filter((e): e is UserPersona => !!e);
    const fields = {
      ...input,
      title: input.title.trim(),
      project: input.project?.trim() || undefined,
      note: input.note?.trim() || undefined,
      assigneeEmails: people.map(p => p.email.toLowerCase()),
      assigneeNames: people.map(p => p.name),
      assigneeEmail: people[0]?.email.toLowerCase(),
      assigneeName: people[0]?.name,
      dueDate: input.dueDate || undefined,
      updatedAt: stamp,
      updatedByName: currentUser.name,
    };
    if (existingId) {
      setTeamTasks(prev =>
        prev.map(t =>
          t.id === existingId
            ? {
                ...t,
                ...fields,
                updates:
                  t.workStatus !== fields.workStatus
                    ? [...(t.updates ?? []), progressEntry(`ย้ายไป "${workLabel(fields.workStatus)}"`, { system: true })]
                    : t.updates,
              }
            : t
        )
      );
      showToast('บันทึกงานแล้ว', 'success');
      return;
    }
    const task: TeamTask = {
      ...fields,
      id: `task-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      createdBy: signedInEmail,
      createdByName: currentUser.name,
      createdAt: stamp,
      updates: [progressEntry('สร้างงาน', { system: true })],
    };
    setTeamTasks(prev => [task, ...prev]);
    showToast('เพิ่มงานแล้ว', 'success');
  };
  const canUpdateProgress = (request: DocumentRequest) =>
    isSystemAdmin ||
    canActOnRequest(request) ||
    (isLinkedAccount && handledBy(request, currentUser.departmentId, departmentsByEmail(employees)));
  const addRequestUpdate = (requestId: string, text: string) => {
    if (!text.trim()) return;
    setRequests(prev =>
      prev.map(r =>
        r.id === requestId
          ? { ...r, progressUpdates: [...(r.progressUpdates ?? []), progressEntry(text.trim())], updatedAt: boardStamp() }
          : r
      )
    );
    showToast('บันทึกอัปเดตแล้ว', 'success');
  };
  const addTaskUpdate = (taskId: string, text: string, percent?: number) => {
    if (!text.trim() && percent === undefined) return;
    setTeamTasks(prev =>
      prev.map(t =>
        t.id === taskId
          ? {
              ...t,
              progress: percent ?? t.progress,
              updates: [...(t.updates ?? []), progressEntry(text.trim() || `ความคืบหน้า ${percent}%`, { percent })],
              updatedAt: boardStamp(),
              updatedByName: currentUser.name,
            }
          : t
      )
    );
    showToast('บันทึกอัปเดตแล้ว', 'success');
  };

  const canChangeUpdate = (update: ProgressUpdate) =>
    !update.system && (isAdminLogin || update.byEmail === signedInEmail);
  const changeProgressUpdate: AppContextType['changeProgressUpdate'] = (target, updateId, text) => {
    const apply = (list: ProgressUpdate[] = []) =>
      text === null
        ? list.filter(u => u.id !== updateId)
        : list.map(u => (u.id === updateId ? { ...u, text: text.trim(), editedAt: boardStamp() } : u));
    if (target.kind === 'request') {
      setRequests(prev => prev.map(r => (r.id === target.id ? { ...r, progressUpdates: apply(r.progressUpdates) } : r)));
    } else {
      setTeamTasks(prev =>
        prev.map(t => {
          if (t.id !== target.id) return t;
          const updates = apply(t.updates);
          // A deleted note may have set the percentage: the latest one left that sets it counts
          const progress = [...updates].reverse().find(u => u.percent !== undefined)?.percent;
          return { ...t, updates, progress };
        })
      );
    }
    showToast(text === null ? 'ลบอัปเดตแล้ว' : 'แก้ไขอัปเดตแล้ว', text === null ? 'info' : 'success');
  };

  const deleteTeamTask = (id: string) => {
    setTeamTasks(prev => prev.filter(t => t.id !== id));
    showToast('ลบงานแล้ว', 'info');
  };

  const canViewRequest = (request: DocumentRequest): boolean => {
    if (isSystemAdmin) return true;
    if (request.requestorId === currentUser.id) return true;
    if (request.steps.some(step => step.status !== 'waiting' && isMine(step.approverEmail))) return true;
    // Whoever handed a step on keeps seeing the request they passed along
    if (request.steps.some(step => step.forwards?.some(f => isMine(f.fromEmail)))) return true;
    // Members of the department that handles the request see it, whatever their role (also
    // the team whose member holds it now: it is on their department's work board)
    return (
      request.departmentId === currentUser.departmentId ||
      (isLinkedAccount && handledBy(request, currentUser.departmentId, departmentsByEmail(employees)))
    );
  };

  const myRequests = requests.filter(r => r.requestorId === currentUser.id);
  const approvalQueue = requests.filter(canActOnRequest);

  // Approval alerts go to the person who can act on them (and admins, who may act for anyone)
  const myNotifications = emailNotifications.filter(notif => mayActFor(notif.recipientEmail));

  // Latest progress on each of the current user's own requests
  const myStatusUpdates: RequestStatusUpdate[] = myRequests.flatMap((req): RequestStatusUpdate[] => {
    let latestIndex = -1;
    req.steps.forEach((step, idx) => {
      if (idx > 0 && step.timestamp && (step.status === 'approved' || step.status === 'rejected')) {
        latestIndex = idx;
      }
    });
    if (latestIndex < 0) return [];

    const step = req.steps[latestIndex];
    const nextStep = req.steps[latestIndex + 1];
    const base = {
      key: `${req.id}:${latestIndex}:${step.status}`,
      requestId: req.id,
      requestCode: req.code,
      requestTitle: req.title,
      comment: step.comment,
      timestamp: step.timestamp || req.updatedAt,
    };

    if (step.status === 'rejected') {
      return [{ ...base, kind: 'returned' as const, message: `ถูกตีกลับที่ขั้น "${step.stepTitle}"` }];
    }
    if (req.status === 'approved' || !nextStep) {
      return [{ ...base, kind: 'completed' as const, message: 'อนุมัติครบทุกขั้นตอนแล้ว' }];
    }
    return [
      {
        ...base,
        kind: 'progress' as const,
        message: `ผ่านขั้น "${step.stepTitle}" แล้ว — รอ: ${nextStep.stepTitle}`,
      },
    ];
  });

  const unseenStatusUpdateCount = myStatusUpdates.filter(u => !seenStatusUpdateKeys.includes(u.key)).length;

  const markStatusUpdatesSeen = () => {
    setSeenStatusUpdateKeys(prev => {
      const missing = myStatusUpdates.map(u => u.key).filter(key => !prev.includes(key));
      return missing.length > 0 ? [...prev, ...missing] : prev;
    });
  };

  const selectedNotification = useMemo(() => {
    return emailNotifications.find(n => n.id === selectedNotificationId) || null;
  }, [emailNotifications, selectedNotificationId]);

  // Personalized stats
  const userPendingCount = useMemo(() => {
    return requests.filter(r => r.status === 'in_review' || r.status === 'pending').length;
  }, [requests]);

  const userApprovedCount = useMemo(() => {
    return requests.filter(r => r.status === 'approved').length;
  }, [requests]);

  const userTotalCount = requests.length;

  return (
    <AppContext.Provider
      value={{
        departments: CORPORATE_DEPARTMENTS,
        currentUser,
        isLinkedAccount,
        devActAs: { allowed: devActAsAllowed, actingAs: devActingAs, set: setDevActAsId },
        isDisabledAccount,
        deleteEmployee,
        employees,
        addEmployee,
        updateEmployee,
        dataReady,
        activeTab,
        setActiveTab,
        activeDeptFilter,
        setActiveDeptFilter,
        offeredForms,
        fillingFormId,
        setFillingFormId,
        requestDrafts,
        resumingDraft,
        openDraft,
        saveRequestDraft,
        deleteRequestDraft,
        formBuilder,
        setFormBuilder,
        activeArticleId,
        setActiveArticleId,
        knowledgeArticles,
        canWriteArticles,
        canEditArticle,
        saveArticle,
        deleteArticle,
        menuPermissions,
        setFormsAccess,
        canManageForms,
        canEditForm,
        saveCustomForm,
        deleteCustomForm,
        isMenuPermittedForUser,
        workflows,
        selectedWorkflowId,
        setSelectedWorkflowId,
        activeWorkflow,
        updateWorkflowStep,
        addWorkflowStep,
        removeWorkflowStep,
        moveWorkflowStep,
        saveWorkflowChanges,
        requests,
        createNewRequest,
        approveRequest,
        rejectRequest,
        forwardRequest,
        resubmitRequest,
        declineRequest,
        returnToStep,
        activeRequest,
        setActiveRequestId,
        emailNotifications,
        selectedNotification,
        setSelectedNotificationId,
        executeEmailAction,
        isNewRequestModalOpen,
        setIsNewRequestModalOpen,
        selectedItRequestCategory,
        setSelectedItRequestCategory,
        openNewRequestModal,
        isEmailSimulatorModalOpen,
        setIsEmailSimulatorModalOpen,
        isPrintModalOpen,
        setIsPrintModalOpen,
        toast,
        showToast,
        isSystemAdmin,
        isAdminLogin,
        canAccessTab: (tab: string) =>
          tab === DASHBOARD_TAB ? isSystemAdmin : canUserAccessTab(isAdminLogin, tab),
        canApprove,
        canActOnRequest,
        canForwardRequest,
        canMoveWork,
        setWorkStatus,
        teamTasks,
        canAddTeamTask,
        canEditTeamTask,
        canDeleteTeamTask,
        saveTeamTask,
        deleteTeamTask,
        canUpdateProgress,
        addRequestUpdate,
        addTaskUpdate,
        canChangeUpdate,
        changeProgressUpdate,
        canViewRequest,
        myRequests,
        approvalQueue,
        myNotifications,
        myStatusUpdates,
        unseenStatusUpdateCount,
        markStatusUpdatesSeen,
        userPendingCount,
        userApprovedCount,
        userTotalCount,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
