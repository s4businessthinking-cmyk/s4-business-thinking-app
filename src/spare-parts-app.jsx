import { useState, useEffect, useRef, useMemo, useCallback, Fragment } from "react";
import {
  createUserWithEmailAndPassword,
  signOut,
  sendEmailVerification,
  sendPasswordResetEmail,
  onAuthStateChanged,
  requestSignupCode,
} from "./backend/auth";
import {
  collection,
  doc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  getDoc,
  getDocs,
  runTransaction,
  writeBatch,
  serverTimestamp,
} from "./backend/firestore";
import {
  auth,
  db,
  FIREBASE_READY,
  COUNTRIES,
  generateInviteCode,
  friendlyAuthError,
} from "./firebase-config";
import {
  offlineCreate,
  offlineUpdate,
  offlineUpsert,
  offlinePatch,
  offlineBulkUpsert,
  offlineRemove,
  offlineList,
  offlineGetById,
  offlineCacheCloudRecords,
  offlineClearShopCollection,
  offlinePurgeLocal,
  offlineDirtyRecords,
  offlinePurgeCleanLocal,
} from "./offline/offlineRepository";
import { persistOfflineDb } from "./offline/sqliteDb.js";
import {
  loadCachedShop,
  saveCachedShop,
  loadShopRecord,
  loadShopSecrets,
  subscribeShopSecrets,
  saveShopRecord,
  shopNeedsSetup,
} from "./offline/shopService";
import {
  pullShopFromCloud,
  uploadPendingShopChanges,
  reconcileShopWithCloud,
  getSyncDashboardStatus,
  getCloudSyncBlockReason,
  fetchShopSecretsFromCloud,
  sortPulledRecords,
  getFailingSyncSamples,
  SHOP_PULL_COLLECTIONS,
} from "./offline/cloudPullService";
import { subscribeShopCollection, subscribeFirebaseAuthReady } from "./offline/realtimeSync";
import {
  ensureLocalAuthBootstrap,
  restoreLocalAuthSession,
  loginWithLocalCredentials,
  loginWithCredentials,
  logoutLocalAuth,
  friendlyLocalAuthError,
  buildProfileFromLocal,
  registerLocalOwnerAccount,
  registerLocalSalesmanAccount,
  addLocalInviteCode,
  repairStaffProfileIfNeeded,
} from "./auth/localAuthBootstrap";
import { getLocalAccessStatus } from "./auth/licenseService";
import { updateLocalUserPassword, updateLocalUserProfile } from "./auth/localAuthService";
import { createStockLedgerEntry, buildStockLedgerEntry, STOCK_COLLECTIONS } from "./inventory/stockManagementService";

import ReorderAlertCard from "./inventory/ReorderAlertCard";
import { useLowStock } from "./inventory/useLowStock.js";
import { useOverdueReminders } from "./share/useOverdueReminders.js";
import { useAutoReminders } from "./share/useAutoReminders.js";
import { mergeShopSecrets, stripShopSecrets } from "./shared/shopSecrets.js";
import { salesSpecs, specValues } from "./product-master/productSpecs";
import { pricingPatchFromLanding } from "./product-master/pricingFromLanding.js";
import { scheduleStaleClear, cancelStaleClear, STALE_DRAFT_MS } from "./utils/staleDraftClear.js";
import { unitFactorFor, itemBaseQty, rescaleForUnit } from "./inventory/unitConversion";
import StockBadge from "./inventory/StockBadge.jsx";
import { AppUpdatePanel, runStartupUpdatePrompt } from "./update/AppUpdatePanel.jsx";
import BackupPanel from "./backup/BackupPanel.jsx";
import { useShopFinance } from "./dashboard/shopFinance.js";
import ChequeDueAlert, { chequeTypeIcon, chequeTypeLabel } from "./dashboard/ChequeDueAlert.jsx";
import NotificationBell from "./dashboard/NotificationBell.jsx";
import { useTaxAlerts } from "./reports/useTaxAlerts.js";
import PartyFolderList, { FolderToggle, groupInvoicesByParty } from "./invoices/PartyFolderList.jsx";
import { PM_CSS } from "./product-master/pmStyles";
import { SI_CSS, SI_STATUS_COLOR, PM_TH, usePmMobile } from "./sales-invoice/siSkin.js";
import MobileMenuDrawer from "./dashboard/MobileMenuDrawer.jsx";
import SideMenuGroups from "./dashboard/SideMenuGroups.jsx";
import DashboardQuickNav from "./dashboard/DashboardQuickNav.jsx";
import AppGlobalSearch from "./dashboard/AppGlobalSearch.jsx";
import { groupMenuItems } from "./dashboard/menuGroups.js";
import { useEscapeKey, useWindowState, WindowButtons, MinimizedChip } from "./components/WindowChrome.jsx";
import PrintSettingsWindow from "./print/PrintSettingsWindow.jsx";
import { loadPrintSettings, hydratePrintSettingsFromDisk, docSettingsFor, paperCss, printHtmlDocument, printWithSettings, canPickPrinter } from "./print/printSettings.js";
import { applyDesign, loadPrintDesign, layoutAppliesTo, renderLayoutDocument, amountInWords, generateStatementHTML, SAMPLE_DATA, shopHeaderExtras } from "./print/printDesign.js";
import { useChequeDueNotifications } from "./dashboard/chequeNotifications.js";
import { useEmployeeAlerts } from "./employees/useEmployeeAlerts.js";
import { alertText as employeeAlertText } from "./employees/employeeAlerts.js";
import VendorChequeWizard from "./vouchers/VendorChequeWizard.jsx";
import OwnerPinModal from "./auth/OwnerPinModal.jsx";
import ChequeHandoverModal from "./vouchers/ChequeHandoverModal.jsx";
import { chequeVoucherHtml, chequeHandoverHtml, chequeAmountOfVoucher } from "./vouchers/chequeDocs.js";
import { saveHandoverDocs, loadHandoverDocs, handoverSummary } from "./vouchers/chequeHandoverStore.js";
import { startAutoBackup } from "./backup/backupService.js";
import { saveTextFile } from "./utils/saveTextFile.js";
import { ProductTypeaheadInput } from "./components/ProductTypeaheadInput.jsx";
import SalesInvoiceDesktopForm from "./sales-invoice/SalesInvoiceDesktopForm.jsx";
import ProductInvoiceEntryInfo from "./sales-invoice/ProductInvoiceEntryInfo.jsx";
import PurchaseInvoiceDesktopForm from "./purchase/PurchaseInvoiceDesktopForm.jsx";
import { purchaseOptionsOf, rateOf, isForeign, lineToBase, batchReasons, nextBatchNo } from "./purchase/purchaseOptions.js";
import { computeStockMap, loadInvoiceRows, setServerStockForStaff } from "./inventory/stockFromInvoices";
import { batchStockByProduct, saleBatchChoices } from "./inventory/batchStock";
import BatchPickModal from "./sales-invoice/BatchPickModal";
import { CURRENCIES } from "./reports/taxDomain.js";
import AgainstInvoiceVoucherWindow from "./vouchers/AgainstInvoiceVoucherWindow.jsx";
import PartyLedgerWindow from "./vouchers/PartyLedgerWindow.jsx";
import PartyPickerWindow, { CUSTOMER_PICKER_COLS } from "./components/PartyPickerWindow.jsx";
import PdcWindow from "./vouchers/PdcWindow.jsx";
import { logAudit } from "./utils/auditLog.js";
import VendorMasterScreen, { EMPTY_VENDOR } from "./vendor-master/VendorMasterScreen.jsx";
import CustomerMasterScreen, { EMPTY_CUSTOMER } from "./customer-master/CustomerMasterScreen.jsx";
import { syncOpeningBill, isOpeningBill } from "./utils/openingBill.js";
import { isBranchTransferBill } from "./branch-transfer/branchTransferDomain.js";
import { BRANCH_TRANSFER_COLLECTIONS, listShopRecords } from "./branch-transfer/branchTransferService.js";
import BranchLoginGate from "./branch-transfer/BranchLoginGate.jsx";
import { clearActiveBranch, clearAllActiveBranches, getActiveBranch, setActiveBranch } from "./branch-transfer/branchSession.js";
import { branchDefaultsOf } from "./branch-transfer/userBranchDefaults.js";
import { getOwnerActiveCompanyFile, setOwnerActiveCompanyFile } from "./branch-transfer/companyFileSession.js";
import { listOwnerCompanyFiles } from "./branch-transfer/branchCompanyFile.js";
import { loadCustomersForLedgerShop, loadVendorsForLedgerShop } from "./branch-transfer/companyPartyLoader.js";
import ReturnsTab, { returnsAsLedgerVouchers } from "./returns/ReturnsTab.jsx";
import VouchersTab from "./vouchers/VouchersTab.jsx";
import StockAdjustmentTab from "./returns/StockAdjustmentTab.jsx";
import StockConvertTab from "./returns/StockConvertTab.jsx";
import PurchaseDocsTab from "./purchase/PurchaseDocsTab.jsx";
import EmployeesTab from "./employees/EmployeesTab.jsx";
import AttendanceTab from "./employees/AttendanceTab.jsx";
import BankRecTab from "./accounts/BankRecTab.jsx";
import PartnersTab from "./partners/PartnersTab.jsx";
import PermissionMatrix from "./team/PermissionMatrix.jsx";
import UserGroupsPanel from "./team/UserGroupsPanel.jsx";
import { groupPermissions, memberGroupState, userGroupsOf } from "./team/permissionMatrix.js";
import PeriodLockPanel from "./accounts/PeriodLockPanel.jsx";
import BarcodeLabelsTab from "./labels/BarcodeLabelsTab.jsx";
import UserDefaultsEditor, { START_TABS } from "./team/UserDefaultsEditor.jsx";
import { isAcceptablePassword } from "./auth/passwordRules.js";
import RemindersTab from "./reminders/RemindersTab.jsx";
import { useReminderAlerts } from "./reminders/useReminderAlerts.js";
import { reminderAlertText } from "./reminders/reminders.js";
import CalculatorWindow from "./tools/CalculatorWindow.jsx";
import { periodLockOf, setActivePeriodLock, withoutPeriodLock } from "./accounts/periodLock.js";
import { usePartnerAlerts } from "./partners/usePartnerAlerts.js";
import { partnerAlertText } from "./partners/partners.js";
import JobCardTab from "./jobcard/JobCardTab.jsx";
import AuditLogTab from "./returns/AuditLogTab.jsx";
import ProfitLossReport from "./reports/ProfitLossReport.jsx";
import TaxReport from "./reports/TaxReport.jsx";
import ShopInfoSettings from "./settings/ShopInfoSettings.jsx";
import ExpensesTab from "./expenses/ExpensesTab.jsx";
import {
  BranchTransferSettingsPanel,
  BranchTransferWorkspace,
  branchTransferMenuLabel,
  useBranchTransferInbox,
  branchTransferSettingsCopy,
  useBranchTransferAccess,
} from "./branch-transfer/BranchTransferNative.jsx";
import { APP_VERSION } from "./update/githubUpdateService";
import {
  createShopStaffUser,
  listShopTeamMembers,
  mergeTeamMembers,
  assembleShopTeam,
  removeShopTeamMember,
  backfillLegacyTeamMembers,
  backfillShopStaffCloudRecords,
  updateShopMemberPermissions,
  updateShopMemberPosition,
  resetShopMemberPassword,
  updateOwnPassword,
} from "./auth/userManagementService";
import ProductMasterScreen from "./product-master/ProductMasterScreen.jsx";
import { code128SvgMarkup } from "./product-master/code128.js";

import s4LogoUrl from "./assets/s4-logo.png";
import { TR } from "./i18n/translations.js";
import { takeFreshRunSignOut } from "./auth/sessionPerRun.js";
import { touchOfflineSession, SESSION_IDLE_MS } from "./auth/authSession.js";
import { keepsSlidingSession } from "./utils/mobileRuntime.js";
import { shouldOfferCloudSignup } from "./offline/cloudAccessPolicy.js";
import { useFirebaseAuthReady } from "./auth/useFirebaseAuthReady.js";
import { localIsoDate } from "./utils/localIsoDate.js";
import { UAE_BANKS, amountToWordsAED } from "./cheque/chequeConfig.js";
import ChequePrinterTab from "./cheque/ChequePrinterTab.jsx";
import { DEFAULT_PERMISSIONS, piN2, piR2, nsmatch, piFmt2, PI_VOUCHER_METHODS, PARTY_CODE, partyCodeNumber, reserveShopSerial, formatPartyCode, deviceSerialTag, STOCK_AFFECTING_INVOICE_STATUSES, billLeaveGuard, applyInvoiceStockEffect, unlinkedStockOk, voucherParties, toVoucherView, nsq, nextPartyCode, PI_PREFIX } from "./shared/appShared.jsx";
import { generatePaymentVoucherHTML, generateSalesInvoiceHTML, printPaymentVoucher, siUnitOptionsFor, productRatesEnabled, SI_PAY } from "./sales-invoice/salesInvoiceShared.js";
import { SalesInvoiceTab } from "./sales-invoice/SalesInvoiceTab.jsx";
import { PurchaseInvoiceTab } from "./purchase/PurchaseInvoiceTab.jsx";
import { PiSalesmanView } from "./purchase/PiSalesmanView.jsx";
import { _globalS, LOGO_URL, APP_NAME, THEMES, getStyles } from "./shared/appShared.jsx";

const _erpS = getStyles(THEMES.erp);
const _erpDarkS = getStyles(THEMES.erpDark);
import BillHoldLeaveModal from "./components/BillHoldLeaveModal.jsx";
import { Header } from "./components/AppHeader.jsx";
import { ShopSetupWizard, SetupScreen, SignupRolePicker, SignupForm, LoginScreen, VerifyGate, ChangePasswordScreen } from "./auth/AuthScreens.jsx";
import { InviteCodeRow, PermToggle } from "./team/TeamControls.jsx";
import { ExcelImportModal } from "./components/ExcelImportModal.jsx";
import { ProfilePasswordSettings, LicenseActivationPanel, HelpSettingsPanel, SyncSettingsPanel } from "./settings/SettingsPanels.jsx";
import { DashboardTab } from "./dashboard/DashboardTab.jsx";
import { OrderSupplierPicker, PriceCell } from "./components/OrderInputs.jsx";
import { SettingsPage } from "./settings/SettingsPage.jsx";
import { CompaniesScreen } from "./orders/CompaniesScreen.jsx";
import { OwnerOrdersScreen } from "./orders/OwnerOrdersScreen.jsx";
import { ShopOrderScreen } from "./orders/ShopOrderScreen.jsx";
import { newItem, loadWaStyle, saveWaStyle, loadSiShowCode, loadSiColor, useWindowWidth, mergeProductCatalog, backfillPartyCodes, isActiveProduct, compareProductNames, productSearchText, isBlankProduct, pushOrdersNow, ORDER_PREFIX, SC, mergePartyRow, CM_IMPORT_COLUMNS, VM_IMPORT_COLUMNS, emptyVendor, WA_STYLES, TAB_SHORTCUT_KEYS, ERP_MOBILE_CSS, saveSiShowCode, saveSiColor, designPreviewHtml, loadLang, saveLang, loadTheme, saveTheme, saveCachedProfile } from "./app/mainAppHelpers.js";
import { renderMainLayout } from "./app/renderMainLayout.jsx";
import { createOrderRenderers } from "./orders/orderRenderers.jsx";
import { renderTabContent } from "./app/renderTabContent.jsx";
import { useNavigationState } from "./app/useNavigationState.jsx";
import { useOrderTeamActions } from "./orders/useOrderTeamActions.js";
import { useProductActions } from "./products/useProductActions.js";
import { useGlobalSearch } from "./app/useGlobalSearch.js";
import { useProductForm } from "./products/useProductForm.js";
import { useProductsLoader } from "./products/useProductsLoader.js";
import { useShopDataSync } from "./app/useShopDataSync.js";
import { useCloudSync } from "./app/useCloudSync.js";
















// ─── MAIN APP ─────────────────────────────────────────────────
function MainApp({ t, lang, setLang, user, profile, shop:shopProp, toast, s:sBase, th:thBase, theme, setTheme, onLogout, onProfileUpdate }) {
  const isOwner = profile.role==="owner";
  const isSalesman = !isOwner;
  const homeShopId = isOwner ? (profile.shopId || "") : "";
  const [ledgerShopId, setLedgerShopId] = useState(() => (isOwner ? getOwnerActiveCompanyFile(profile.shopId || "") : profile.shopId || ""));
  const [companyFiles, setCompanyFiles] = useState([]);
  const [companyFileTick, setCompanyFileTick] = useState(0);
  const shopId = isOwner ? (ledgerShopId || profile.shopId) : profile.shopId;
  const branchAdminShopId = isOwner ? (homeShopId || shopId) : shopId;
  const viewingBranchCompanyFile = isOwner && homeShopId && shopId !== homeShopId;

  const perms   = { ...DEFAULT_PERMISSIONS, ...(profile.permissions || {}) };
  setServerStockForStaff(!isOwner);
  const can     = useCallback((key) => isOwner||perms[key]===true, [isOwner, profile.permissions]); // eslint-disable-line react-hooks/exhaustive-deps
  const canManageProducts = can("manageProducts");
  const canSeeProductCost = canManageProducts || can("managePurchase");
  const patchProductInList = useCallback((productId, patch) => {
    setProducts((prev) => prev.map((p) => (p.id === productId ? { ...p, ...patch } : p)));
  }, []);
  const isOrderManager = !isOwner&&(can("setStatus")||can("setPrices")||can("markDelivery")||can("deleteOrder"));

  const [orders,setOrders]=useState([]);
  const [cos,setCos]=useState([]);
  const [team,setTeam]=useState([]);
  const [inviteCodes,setInviteCodes]=useState([]);
  const [products,setProducts]=useState([]);
  const [syncState,setSyncState]=useState("connecting");
  // Genuine Firebase Auth session (auth.currentUser), distinct from the local-only
  // offline session that can hand us a usable shopId before/without one. Every
  // Firestore onSnapshot listener below gates on this so a local-only session never
  // attaches a shopId-scoped listener that would just permission-deny silently.
  const authSyncReady = useFirebaseAuthReady();

  // Visible, non-spammy status when we're online but the real-time listeners
  // above are deliberately not attached because there's no genuine Firebase
  // Auth session yet (a local-only session came up first, or the session
  // never established one). Reported as "reconnecting" — the listeners
  // above re-attach automatically the moment authSyncReady flips true.
  useEffect(() => {
    if (!shopId || authSyncReady) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setSyncState("reconnecting");
  }, [shopId, authSyncReady]);
  const [localShop,setLocalShop]=useState(shopProp);
  const userGroups = useMemo(()=>userGroupsOf(localShop), [localShop]);
  const periodLock = periodLockOf(localShop);
  setActivePeriodLock(periodLock.lockDate);

  const [tab,setTabState]=useState("dashboard");
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const setTab = (next) => {
    if (next === tabRef.current) return;
    const leave = billLeaveGuard.current?.leave;
    if (!leave) {
      setTabState(next);
      return;
    }
    const result = leave();
    if (result && typeof result.then === "function") {
      result.then((ok) => { if (ok) setTabState(next); });
      return;
    }
    if (result) setTabState(next);
  };

  // A Bangla IME (phonetic typing) can fire a synthetic Ctrl/Meta keydown while composing a
  // character inside a text field; skip the Ctrl+O / Ctrl+U / Ctrl+L shortcuts in that case so
  // typing a vendor/customer name doesn't suddenly jump the whole app to a different tab.
  // Do NOT skip just because the focus is in an input — on the website Chrome would then
  // steal Ctrl+U as view-source, Ctrl+O as Open file, and Ctrl+L as the address bar.
  const isImeComposing = (event) => event.isComposing || event.keyCode === 229;

  // Global desktop shortcut: open Product Master from anywhere in the app.
  useEffect(() => {
    const onProductMasterShortcut = (event) => {
      if (event.key !== "F2") return;
      if (isImeComposing(event)) return;
      if (!(isOwner || perms.viewProducts === true)) return;
      event.preventDefault();
      if (document.querySelector("[data-si-modal-open]")) return;
      setTab("products");
    };
    window.addEventListener("keydown", onProductMasterShortcut);
    return () => window.removeEventListener("keydown", onProductMasterShortcut);
  }, [isOwner, perms.viewProducts]);

  // Vouchers screen tiles open the receipt / payment window inside Sales / Purchase.
  const [siVoucherReq,setSiVoucherReq] = useState(0);
  const [piVoucherReq,setPiVoucherReq] = useState(0);

  // Global desktop shortcut: F3 opens a new purchase invoice.
  const [piNewReq,setPiNewReq] = useState(0);
  const [piNewVendor,setPiNewVendor] = useState(null);
  useEffect(() => {
    const onPurchaseShortcut = (event) => {
      if (event.key !== "F3") return;
      if (!(isOwner || perms.managePurchase === true)) return;
      event.preventDefault();
      if (document.querySelector("[data-si-modal-open]")) return;
      const go = () => { setTabState("purchase"); setPiNewReq(Date.now()); };
      if (tabRef.current === "purchase") { go(); return; }
      const leave = billLeaveGuard.current?.leave;
      if (!leave) { go(); return; }
      const result = leave();
      if (result && typeof result.then === "function") result.then((ok) => { if (ok) go(); });
      else if (result) go();
    };
    window.addEventListener("keydown", onPurchaseShortcut);
    return () => window.removeEventListener("keydown", onPurchaseShortcut);
  }, [isOwner, perms.managePurchase]);

  // Global desktop shortcut: F4 opens a new sales invoice.
  const [siNewReq,setSiNewReq] = useState(0);
  const [siNewCustomer,setSiNewCustomer] = useState(null);
  const [siBranchSalesPrefill, setSiBranchSalesPrefill] = useState(null);
  const [branchSalesLinks, setBranchSalesLinks] = useState([]);
  const [branchSessionTick, setBranchSessionTick] = useState(0);
  useEffect(() => {
    const onSalesShortcut = (event) => {
      if (event.key !== "F4") return;
      if (!(isOwner || perms.manageSales === true)) return;
      event.preventDefault();
      if (document.querySelector("[data-si-modal-open]")) return;
      const go = () => { setTabState("sales"); setSiNewReq(Date.now()); };
      if (tabRef.current === "sales") { go(); return; }
      const leave = billLeaveGuard.current?.leave;
      if (!leave) { go(); return; }
      const result = leave();
      if (result && typeof result.then === "function") result.then((ok) => { if (ok) go(); });
      else if (result) go();
    };
    window.addEventListener("keydown", onSalesShortcut);
    return () => window.removeEventListener("keydown", onSalesShortcut);
  }, [isOwner, perms.manageSales]);

  // Global desktop shortcut: Ctrl+O opens Vendor Master.
  useEffect(() => {
    const onVendorShortcut = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || String(event.key).toLowerCase() !== "o") return;
      if (isImeComposing(event)) return;
      event.preventDefault();
      if (!(isOwner || perms.viewVendors === true || perms.manageVendors === true)) return;
      if (document.querySelector("[data-si-modal-open]")) return;
      setTab("vendors");
    };
    window.addEventListener("keydown", onVendorShortcut, true);
    return () => window.removeEventListener("keydown", onVendorShortcut, true);
  }, [isOwner, perms.viewVendors, perms.manageVendors]);

  // Global desktop shortcut: Ctrl+U opens Customer Master.
  useEffect(() => {
    const onCustomerShortcut = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || String(event.key).toLowerCase() !== "u") return;
      if (isImeComposing(event)) return;
      event.preventDefault();
      if (!(isOwner || perms.manageCustomers === true)) return;
      if (document.querySelector("[data-si-modal-open]")) return;
      setTab("customers");
    };
    window.addEventListener("keydown", onCustomerShortcut, true);
    return () => window.removeEventListener("keydown", onCustomerShortcut, true);
  }, [isOwner, perms.manageCustomers]);

  // ── INVOICE STATE ──
  // items = confirmed invoice list (locked rows)
  // currentItem = the form being filled right now
  const [items,setItems]=useState([]);
  const [currentItem,setCurrentItem]=useState(newItem());
  const [note,setNote]=useState("");
  const [editingOrderId,setEditingOrderId]=useState(null);
  const orderEditBaselineRef = useRef("");
  const nameRef = useRef(null);

  const [selOrder,setSelOrder]=useState(null);
  const [orderStatusPage,setOrderStatusPage]=useState("pending");
  const [supplierPickerTarget,setSupplierPickerTarget]=useState(null);
  const [orderReceive,setOrderReceive]=useState(null);
  const [orderReceiveSaving,setOrderReceiveSaving]=useState(false);
  const [supplierPickerQuery,setSupplierPickerQuery]=useState("");
  const supplierPickerInputRef = useRef(null);
  const [priceEditorTarget,setPriceEditorTarget]=useState(null);
  const [priceEditorValue,setPriceEditorValue]=useState("");
  const priceEditorInputRef = useRef(null);

  const [editId,setEditId]=useState(null);
  const [editNm,setEditNm]=useState(""); const [editPh,setEditPh]=useState("");
  const [newNm,setNewNm]=useState(""); const [newPh,setNewPh]=useState("");
  const [showAdd,setShowAdd]=useState(false);
  const [copyState,setCopyState]=useState(false);
  const [vendors, setVendors] = useState([]);
  const [customers, setCustomers] = useState([]);

  const [searchQ,setSearchQ]=useState("");
  const [waStyle,setWaStyleState]=useState(loadWaStyle());
  const setWaStyle = (v) => { setWaStyleState(v); saveWaStyle(v); };
  const [siShowCode,setSiShowCode] = useState(loadSiShowCode);
  const [siColorPrint,setSiColorPrint] = useState(loadSiColor);
  useEffect(() => { hydratePrintSettingsFromDisk().catch(() => {}); }, []);

  const windowWidth = useWindowWidth();
  const isDesktop = windowWidth >= 768;
  const erpSkin = !isDesktop && tab !== "dashboard";
  const [menuOpen, setMenuOpen] = useState(false);
  const [printSettingsOpen, setPrintSettingsOpen] = useState(false);
  const [pageMax, setPageMax] = useState(false);
  const [minTab, setMinTab] = useState(null);
  useEffect(() => { if (minTab && tab === minTab) setMinTab(null); }, [tab, minTab]);
  const erpDark = erpSkin && theme === "dark";
  const th = erpSkin ? (erpDark ? THEMES.erpDark : THEMES.erp) : thBase;
  const s = erpSkin ? (erpDark ? _erpDarkS : _erpS) : sBase;
  const [licenseAccess, setLicenseAccess] = useState(null);
  const [syncRefreshKey, setSyncRefreshKey] = useState(0);
  const [clearingProducts, setClearingProducts] = useState(false);
  const productBulkDeleteRef = useRef(false);
  const [licenseAccessLoading, setLicenseAccessLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const access = await getLocalAccessStatus();
        if (!cancelled) setLicenseAccess(access);
      } catch (accessError) {
        console.warn("[S4 License] MainApp access status failed", accessError);
      } finally {
        if (!cancelled) setLicenseAccessLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const [syncDashboard, setSyncDashboard] = useState(null);
  const [cloudPullBusy, setCloudPullBusy] = useState(false);
  const cloudPullRunRef = useRef(null);
  const [cloudUploadBusy, setCloudUploadBusy] = useState(false);
  const [lastCloudPullAt, setLastCloudPullAt] = useState(null);
  const [settingsPage,setSettingsPage]=useState(null);
  const [teamEmployees,setTeamEmployees]=useState([]);
  useEffect(() => {
    if (!isOwner || tab!=="settings" || settingsPage!=="team") return;
    let alive = true;
    offlineList("employees")
      .then(res => { if (alive) setTeamEmployees((Array.isArray(res) ? res : (res?.records || [])).map(r => ({ ...(r.data || r), id:(r.data?.id || r.document_id || r.id) })).filter(e=>e.shopId===shopId)); })
      .catch(err => console.warn("[S4 Team] employee list failed", err));
    return () => { alive = false; };
  }, [isOwner, tab, settingsPage, shopId]);
  const [orderSettingsSaving,setOrderSettingsSaving]=useState(false);
  const [orderModuleOverride,setOrderModuleOverride]=useState(null);
  const orderModuleEnabled = orderModuleOverride ?? (localShop?.orderModuleEnabled === true);
  const branchTransferAccess = useBranchTransferAccess({
    shopId: branchAdminShopId || shopId, user, profile, isOwner,
  });
  const branchTransferSettings = branchTransferAccess.settings;
  const setBranchTransferSettings = branchTransferAccess.setSettings;
  const reloadCustomersFromOffline = useCallback(async () => {
    if (!shopId) return;
    try {
      const docs = await loadCustomersForLedgerShop(shopId, { ...localShop, shopId }, branchTransferSettings, { can });
      setCustomers(docs);
    } catch (err) {
      console.warn("[S4] customers reload failed", err);
    }
  }, [shopId, localShop, branchTransferSettings, can]);
  const reloadVendorsFromOffline = useCallback(async () => {
    if (!shopId) return;
    try {
      const docs = await loadVendorsForLedgerShop(shopId, { ...localShop, shopId }, branchTransferSettings, { can });
      setVendors(docs);
    } catch (err) {
      console.warn("[S4] vendors reload failed", err);
    }
  }, [shopId, localShop, branchTransferSettings, can]);
  const canUseBranchTransfer = branchTransferAccess.canUse;
  const btInbox = useBranchTransferInbox({ shopId, user, profile, enabled: canUseBranchTransfer });
  useEffect(() => {
    if (!canUseBranchTransfer || !shopId) { setBranchSalesLinks([]); return undefined; }
    let alive = true;
    listShopRecords(BRANCH_TRANSFER_COLLECTIONS.BRANCHES, branchAdminShopId || shopId)
      .then((rows) => {
        if (!alive) return;
        setBranchSalesLinks((rows || []).filter((b) => b && b.active !== false).map((b) => ({ id: b.id, name: b.name || b.code || b.id })));
      })
      .catch(() => { if (alive) setBranchSalesLinks([]); });
    return () => { alive = false; };
  }, [canUseBranchTransfer, shopId, branchAdminShopId, branchTransferSettings?.enabled]);

  useEffect(() => {
    if (!isOwner || !homeShopId) return;
    setLedgerShopId(getOwnerActiveCompanyFile(homeShopId));
  }, [isOwner, homeShopId]);

  useEffect(() => {
    if (!isOwner || !homeShopId) {
      setCompanyFiles([]);
      return;
    }
    let cancelled = false;
    listOwnerCompanyFiles(homeShopId).then((rows) => { if (!cancelled) setCompanyFiles(rows || []); });
    return () => { cancelled = true; };
  }, [isOwner, homeShopId, companyFileTick, branchTransferSettings?.enabled]);

  useEffect(() => {
    if (!isOwner || !ledgerShopId) return;
    loadShopRecord(ledgerShopId).then((shop) => { if (shop) setLocalShop(shop); });
  }, [isOwner, ledgerShopId]);

  const switchCompanyFile = useCallback(async (targetShopId) => {
    if (!isOwner || !homeShopId) return;
    const next = String(targetShopId || homeShopId).trim() || homeShopId;
    setOwnerActiveCompanyFile(homeShopId, next);
    setLedgerShopId(next);
    const shop = await loadShopRecord(next);
    if (shop) setLocalShop(shop);
    else if (next === homeShopId && shopProp) setLocalShop(shopProp);
    clearActiveBranch(homeShopId);
    setBranchSessionTick((v) => v + 1);
    setSyncRefreshKey((v) => v + 1);
    setSettingsPage(null);
    setTab("dashboard");
    setCompanyFileTick((v) => v + 1);
  }, [isOwner, homeShopId, shopProp]);

  const btSeenRef = useRef(null);
  useEffect(() => {
    const ids = new Set(btInbox.map((tr) => tr.id));
    const seen = btSeenRef.current;
    btSeenRef.current = ids;
    if (!seen) return;
    const mine = new Set([user?.uid, profile?.localUserId].filter(Boolean));
    const fresh = btInbox.filter((tr) => !seen.has(tr.id) && !mine.has(tr.createdBy) && !mine.has(tr.dispatchedBy));
    if (!fresh.length) return;
    const first = fresh[0];
    toast(lang==="bn"
      ? `নতুন Branch Transfer এসেছে: ${first.transferNo||""}${first.branchName?` → ${first.branchName}`:""}${fresh.length>1?` (+${fresh.length-1})`:""} — রিসিভ করুন`
      : `New branch transfer: ${first.transferNo||""}${first.branchName?` → ${first.branchName}`:""}${fresh.length>1?` (+${fresh.length-1})`:""} — please receive`);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [btInbox]);

  const saveOrderModuleEnabled = async (enabled) => {
    if (!isOwner || !shopId || !localShop) return;
    if (orderSettingsSaving) return;
    setOrderSettingsSaving(true);
    setOrderModuleOverride(enabled);
    try {
      const updated = await saveShopRecord(
        shopId,
        { ...localShop, orderModuleEnabled: enabled },
        { ownerUid: user?.uid, profile, user }
      );
      setLocalShop(prev => mergeShopRecord(prev, updated));
      if (!enabled && (tab === "owner" || tab === "shop")) setTab("dashboard");
      toast(enabled ? (lang==="bn"?"Order option চালু হয়েছে":"Order option enabled") : (lang==="bn"?"Order option বন্ধ হয়েছে":"Order option disabled"));
    } catch (error) {
      hErr(error);
    } finally {
      setOrderSettingsSaving(false);
    }
  };

  const [staffForm, setStaffForm] = useState({ username:"", password:"", personName:"", mobile:"", position:"Salesman" });
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffPwReset, setStaffPwReset] = useState({});

  const profileSyncRef = useRef(profile);
  profileSyncRef.current = profile;

  const { applyShopRecord, mergeShopRecord, mergeVisibleOrders, refreshLicenseAccess, refreshSyncDashboard, runCloudDownload, runCloudUpload } = useCloudSync({ authSyncReady, cloudPullRunRef, isOrderManager, isOwner, lang, localShop, onLogout, onProfileUpdate, profile, profileSyncRef, setCloudPullBusy, setCloudUploadBusy, setCos, setCustomers, setInviteCodes, setLastCloudPullAt, setLicenseAccess, setLicenseAccessLoading, setLocalShop, setOrders, setProducts, setSyncDashboard, setSyncRefreshKey, setSyncState, setTeam, setVendors, shopId, syncDashboard, t, toast, user });

  const { calcMode, empFocus, employeeAlertList, finance, openEmployeeAlert, partnerAlertList, productMaintenance, productMaintenanceId, productMaintenanceRef, productReplacementActive, productsLoading, rebuildTeam, reminderAlertList, securityChequeAlertList, setCalcMode, setEmpFocus, setProductMaintenance, setProductReplacementActive, setProductsLoading, teamPermissionOverridesRef, warrantyAlertList } = useShopDataSync({ applyShopRecord, authSyncReady, branchTransferSettings, can, customers, inviteCodes, isOrderManager, isOwner, lang, localShop, mergeVisibleOrders, refreshLicenseAccess, refreshSyncDashboard, runCloudDownload, setCos, setCustomers, setInviteCodes, setLastCloudPullAt, setSettingsPage, setSyncRefreshKey, setSyncState, setTab, setTeam, setVendors, settingsPage, shopId, shopProp, syncState, t, team, toast, user, vendors });

  // low-stock count for the notification bell (refreshes on focus and every few minutes)
  const lowStock = useLowStock(products, shopId, { enabled: !!shopId && (isOwner || can("viewProducts") || can("stockAdjust")) });
  // customers due a payment reminder today, only while the owner has switched reminders on
  // ASP / reminder-provider secrets: owner-only settings document, folded into the owner's view only.
  const [shopSecrets, setShopSecrets] = useState(null);
  const [shopSecretsReady, setShopSecretsReady] = useState(false);
  // Save / Test / Clear on those screens wait for `ready`: a blank form saved before the secrets arrive would wipe them.
  // Ready means this shop's document was found locally, or the server answered (with it, or that there is none).
  useEffect(() => { setShopSecrets(null); setShopSecretsReady(false); }, [isOwner, shopId]);
  useEffect(() => {
    if (!isOwner || !shopId) return undefined;
    let off = false;
    (async () => {
      let found = await loadShopSecrets(shopId).catch(() => null);
      if (!found) {
        const remote = await fetchShopSecretsFromCloud(shopId);
        // Offline / not signed in yet: stay as is; the next sync refresh runs this again.
        if (!remote.ok) return;
        found = remote.doc;
      }
      if (off) return;
      setShopSecrets(found);
      setShopSecretsReady(true);
    })();
    const unsub = subscribeShopSecrets((id, saved) => { if (id === shopId) { setShopSecrets(saved); setShopSecretsReady(true); } });
    return () => { off = true; unsub(); };
  }, [isOwner, shopId, syncRefreshKey, lastCloudPullAt]);
  const shopForScreens = useMemo(() => (isOwner ? mergeShopSecrets(localShop, shopSecrets) : stripShopSecrets(localShop)), [isOwner, localShop, shopSecrets]);
  const overdueReminders = useOverdueReminders({ shop: shopForScreens, shopId, customers, enabled: isOwner || can("manageCustomers") || can("manageSales") });
  // automatic payment reminders through the owner's HTTPS SMS / email provider, once a day while S4 is open on the chosen device
  useAutoReminders({ shop: shopForScreens, shopId, reminders: overdueReminders, user, profile, cur: t.cur || "AED", shopName: localShop?.companyName || "", lang, toast,
    enabled: isOwner || can("manageCustomers") || can("manageSales"),
    // Mobile: check every 5 min (was 60s). Still runs once/day when due; less wake-up work on phones.
    checkMs: (typeof window !== "undefined" && (window.Capacitor?.isNativePlatform?.() || window.matchMedia?.("(pointer: coarse)")?.matches)) ? 5 * 60 * 1000 : 60 * 1000 });
  const taxAlertList = useTaxAlerts({
    shopId: isOwner ? shopId : null, shop: shopForScreens, products, customers, vendors, lang, toast,
    onOpen: () => { setSettingsPage(null); setTab("tax"); },
  });

  // "Jump here filtered to this party"from Vendor/Customer Master — one-shot, same convention as
  // globalFocusVendorId/globalFocusCustomerId (consumed once, then cleared by the receiving tab).
  const [securityChequeFocusParty, setSecurityChequeFocusParty] = useState(null);
  const [globalOpenWarrantyClaimId, setGlobalOpenWarrantyClaimId] = useState(null);

  const { fetchProducts } = useProductsLoader({ authSyncReady, productBulkDeleteRef, setProducts, setProductsLoading, setSyncRefreshKey, setSyncState, shopId, syncRefreshKey });

  const { chequeHandoverReq, chequePrefill, confirmPmDiscard, createEmptyPmForm, deleteInviteCode, generateNewCode, globalFocusCustomerId, globalFocusProductId, globalFocusVendorId, globalOpenPurchaseInvoiceId, globalOpenReturnInvoiceId, globalOpenSalesInvoiceId, grnIncoming, hErr, loadPmForm, ownerUnlocked, pinModal, pmCatFilter, pmEditId, pmForm, pmOverSales, pmPickForSales, pmReset, pmSearch, purchaseSource, quoteToConvert, savingProduct, setChequeHandoverReq, setChequePrefill, setGlobalFocusCustomerId, setGlobalFocusProductId, setGlobalFocusVendorId, setGlobalOpenPurchaseInvoiceId, setGlobalOpenReturnInvoiceId, setGlobalOpenSalesInvoiceId, setGrnIncoming, setOwnerUnlocked, setPinModal, setPmCatFilter, setPmEditId, setPmForm, setPmOverSales, setPmPickForSales, setPmSearch, setPmShowAdd, setPurchaseSource, setQuoteToConvert, setSavingProduct, startProductEdit } = useProductForm({ isOwner, lang, setSelOrder, setSettingsPage, shopId, tab, toast });

  const { globalSearchCan, globalSearchCanAny, handleGlobalSearchNavigate } = useGlobalSearch({ can, globalFocusProductId, isDesktop, isOwner, perms, products, setGlobalFocusCustomerId, setGlobalFocusProductId, setGlobalFocusVendorId, setGlobalOpenPurchaseInvoiceId, setGlobalOpenSalesInvoiceId, setTabState, startProductEdit, tab, tabRef });

  const { addProduct, clearAllShopProducts, deleteProduct, editProduct, exportProductsCsv, exportWeighingBarcodeCsv, filteredProducts, finishProductReplacement, getFilteredProducts, importProductRecords, pmUpd, printProductBarcodes, removeBlankProducts } = useProductActions({ canManageProducts, canSeeProductCost, clearingProducts, createEmptyPmForm, hErr, isOwner, lang, pmCatFilter, pmEditId, pmForm, pmOverSales, pmReset, pmSearch, productBulkDeleteRef, productMaintenanceId, productMaintenanceRef, productReplacementActive, products, profile, setClearingProducts, setPmEditId, setPmForm, setPmOverSales, setPmPickForSales, setPmShowAdd, setProductMaintenance, setProductReplacementActive, setProducts, setSavingProduct, setSyncRefreshKey, shopId, t, toast, user });

  const { addCo, addItToInvoice, applyGroupToMember, cancelEdit, cancelEditOrder, cancelOrder, closeOrderSupplierPicker, closePriceEditor, closeTeamMember, createBranchCounterLogin, createMainCounterLogin, createStaffMember, delCo, delIt, delOrder, deliverItem, findOrderSupplier, getOrderDisplayNo, handleEnterAdd, handleLogout, markRead, openOrderSupplierPicker, openPriceEditor, patchOrderOffline, resetStaffPassword, saveEdit, saveMemberDefaults, saveMemberPosition, saveOrderReceive, savePermissions, savePriceEditor, saveSupplierPhone, saveUserGroups, searchOrderSuppliers, selectOrderSupplierFromPicker, selectProductToOrder, sendOrder, setCo, setItemStatus, startEdit, startEditOrder, supplierPhone, updCurrentItem, waLinkGroup } = useOrderTeamActions({ can, cos, currentItem, editNm, editPh, editingOrderId, hErr, isOwner, isSalesman, items, lang, localShop, mergeShopRecord, nameRef, newNm, newPh, note, onLogout, orderEditBaselineRef, orderReceive, orderReceiveSaving, orders, priceEditorInputRef, priceEditorTarget, priceEditorValue, products, profile, rebuildTeam, selOrder, setCopyState, setCos, setCurrentItem, setEditId, setEditNm, setEditPh, setEditingOrderId, setItems, setLocalShop, setNewNm, setNewPh, setNote, setOrderReceive, setOrderReceiveSaving, setOrders, setPriceEditorTarget, setPriceEditorValue, setSelOrder, setShowAdd, setStaffForm, setStaffPwReset, setStaffSaving, setSupplierPickerQuery, setSupplierPickerTarget, setTeam, shopId, branchAdminShopId, staffForm, staffPwReset, supplierPickerInputRef, supplierPickerTarget, t, teamPermissionOverridesRef, toast, user, userGroups, vendors, waStyle });

  const showCompanyConsolidated = isOwner && companyFiles.length > 1 && branchTransferSettings?.companyFilePerBranch !== false;
  const { canStaffSupplierArea, canStaffVouchers, closeMenu, currentTabLabel, filterOrders, filterOrdersByStatusPage, goBack, groupByDay, makeShopNo, notificationItems, renderOrderPageTabs, selectFromMenu, setOrderStatus, stPage, staffQuickNavKeys, tabLabelOf, unread, visibleTabs } = useNavigationState({ btInbox, branchSalesLinks, can, canUseBranchTransfer, confirmPmDiscard, employeeAlertList, finance, findOrderSupplier, getOrderDisplayNo, hErr, isDesktop, isOrderManager, isOwner, lang, localShop, menuOpen, openEmployeeAlert, orderModuleEnabled, orderReceive, orderReceiveSaving, orderStatusPage, orders, partnerAlertList, patchOrderOffline, pmOverSales, pmReset, profile, reminderAlertList, searchQ, securityChequeAlertList, setGlobalOpenSalesInvoiceId, setGlobalOpenWarrantyClaimId, setMenuOpen, setOrderReceive, setOrderStatusPage, setPmEditId, setPmOverSales, setPmShowAdd, setSettingsPage, setSiBranchSalesPrefill, setTab, setTabState, settingsPage, shopId, showCompanyConsolidated, t, tab, taxAlertList, lowStockCount: lowStock.rows.length, reminderDueCount: overdueReminders.readyCount, team, th, toast, user, warrantyAlertList });

  const canExpand = isOwner || isOrderManager || can("deleteOrder");

  // Global desktop shortcut: Ctrl+L opens the Global Ledger page (owner only, no PIN).
  useEffect(() => {
    const onLedgerShortcut = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || String(event.key).toLowerCase() !== "l") return;
      if (isImeComposing(event)) return;
      event.preventDefault();
      if (!(isOwner || perms.viewGlobalLedger === true) || document.querySelector("[data-si-modal-open]")) return;
      setTab("globalLedger");
    };
    window.addEventListener("keydown", onLedgerShortcut, true);
    return () => window.removeEventListener("keydown", onLedgerShortcut, true);
  }, [isOwner, perms.viewGlobalLedger]);
  const { OrderCard, ownerLockedPanel } = createOrderRenderers({ can, canExpand, cancelOrder, delOrder, deliverItem, findOrderSupplier, getOrderDisplayNo, isDesktop, isOrderManager, isOwner, isSalesman, lang, markRead, openOrderSupplierPicker, openPriceEditor, s, saveSupplierPhone, selOrder, setCo, setItemStatus, setOrderStatus, setPinModal, setSelOrder, shopName: localShop?.companyName||"", startEditOrder, supplierPhone, t, th, user, waLinkGroup });

  const staffBranchDefaults = useMemo(() => {
    if (isOwner) return null;
    const myDefaults = team.find((m) => (m.uid || m.id) === user?.uid)?.defaults || profile?.defaults || {};
    return branchDefaultsOf(myDefaults);
  }, [isOwner, team, user?.uid, profile?.defaults]);

  useEffect(() => {
    if (!canUseBranchTransfer || !branchTransferSettings?.enabled || !staffBranchDefaults || !shopId) return;
    if (!getActiveBranch(shopId)) {
      setActiveBranch(shopId, { branchId: staffBranchDefaults.stockLocation, branchName: staffBranchDefaults.stockLocationName });
      setBranchSessionTick((v) => v + 1);
    }
  }, [staffBranchDefaults, canUseBranchTransfer, branchTransferSettings?.enabled, shopId]);

  const activeBranch = useMemo(() => getActiveBranch(shopId), [shopId, branchSessionTick]);
  const isChildCompanyFile = localShop?.isBranchCompanyFile === true || viewingBranchCompanyFile;
  const branchLoginRequired = !isChildCompanyFile
    && branchTransferSettings?.companyFilePerBranch !== true
    && canUseBranchTransfer && branchTransferSettings?.enabled && !activeBranch && (isOwner || !staffBranchDefaults);
  const branchLocked = !!activeBranch;
  const switchBranchSession = () => {
    if (!isOwner) return;
    clearActiveBranch(shopId);
    setBranchSessionTick((v) => v + 1);
    setSettingsPage(null);
    setTab("dashboard");
  };
  const logoutWithBranch = () => {
    clearActiveBranch(shopId);
    handleLogout();
  };

  const { tabContent } = renderTabContent({ OrderCard, activeBranch, addCo, addItToInvoice, addProduct, applyGroupToMember, branchAdminShopId, branchLocked, branchTransferSettings, btInbox, calcMode, can, canManageProducts, canSeeProductCost, canStaffSupplierArea, canStaffVouchers, canUseBranchTransfer, cancelEdit, cancelEditOrder, chequeHandoverReq, chequePrefill, clearAllShopProducts, clearingProducts, closeTeamMember, cloudPullBusy, cloudUploadBusy, confirmPmDiscard, cos, createEmptyPmForm, createBranchCounterLogin, createMainCounterLogin, createStaffMember, currentItem, customers, delCo, delIt, deleteInviteCode, deleteProduct, editId, editNm, editPh, editProduct, editingOrderId, empFocus, employeeAlertList, exportProductsCsv, exportWeighingBarcodeCsv, fetchProducts, filterOrders, filterOrdersByStatusPage, filteredProducts, finance, finishProductReplacement, generateNewCode, getFilteredProducts, globalFocusCustomerId, globalFocusVendorId, globalOpenPurchaseInvoiceId, globalOpenReturnInvoiceId, globalOpenWarrantyClaimId, globalOpenSalesInvoiceId, globalSearchCan, grnIncoming, groupByDay, hErr, handleEnterAdd, handleGlobalSearchNavigate, handleLogout: logoutWithBranch, homeShopId, importProductRecords, inviteCodes, isDesktop, isOrderManager, isOwner, items, lang, lastCloudPullAt, loadPmForm, localShop: shopForScreens, secretsReady: shopSecretsReady, makeShopNo, mergeShopRecord, nameRef, newNm, newPh, note, onSwitchBranch: switchBranchSession, openEmployeeAlert, orderModuleEnabled, orderSettingsSaving, orders, ownerLockedPanel, ownerUnlocked, partnerAlertList, patchProductInList, periodLock, piNewReq, piNewVendor, piVoucherReq, pinModal, pmCatFilter, pmEditId, pmForm, pmOverSales, pmPickForSales, pmReset, pmSearch, pmUpd, printProductBarcodes, productMaintenance, productReplacementActive, products, productsLoading, profile, purchaseSource, quoteToConvert, refreshSyncDashboard, reloadCustomersFromOffline, reloadVendorsFromOffline, removeBlankProducts, renderOrderPageTabs, resetStaffPassword, runCloudDownload, runCloudUpload, s, saveEdit, saveMemberDefaults, saveMemberPosition, saveOrderModuleEnabled, savePermissions, saveUserGroups, savingProduct, searchQ, securityChequeAlertList, securityChequeFocusParty, selectProductToOrder, sendOrder, setBranchTransferSettings, setSecurityChequeFocusParty, setCalcMode, setChequeHandoverReq, setChequePrefill, setCustomers, setEditNm, setEditPh, setEmpFocus, setGlobalFocusCustomerId, setGlobalFocusVendorId, setGlobalOpenPurchaseInvoiceId, setGlobalOpenReturnInvoiceId, setGlobalOpenWarrantyClaimId, setGlobalOpenSalesInvoiceId, setGrnIncoming, setLang, setLocalShop, setMenuOpen, setNewNm, setNewPh, setNote, setOwnerUnlocked, setPiNewReq, setPiNewVendor, setPiVoucherReq, setPinModal, setPmCatFilter, setPmEditId, setPmOverSales, setPmSearch, setPmShowAdd, setPrintSettingsOpen, setPurchaseSource, setQuoteToConvert, setSearchQ, setSettingsPage, setShowAdd, setSiBranchSalesPrefill, setSiNewCustomer, setSiNewReq, setSiVoucherReq, setStaffForm, setStaffPwReset, setTab, setTabState, setTheme, setVendors, setWaStyle, settingsPage, shopId, showAdd, siBranchSalesPrefill, siColorPrint, siNewCustomer, siNewReq, siShowCode, siVoucherReq, stPage, staffForm, staffPwReset, staffQuickNavKeys, staffSaving, startEdit, startProductEdit, syncDashboard, syncRefreshKey, syncState, t, tab, tabRef, team, teamEmployees, th, theme, toast, unread, updCurrentItem, user, userGroups, vendors, waStyle, windowWidth });

  if (branchLoginRequired) {
    return (
      <BranchLoginGate
        lang={lang} shopId={shopId} profile={profile} team={team} isOwner={isOwner}
        branches={branchSalesLinks} shopName={localShop?.companyName || ""}
        s={s} theme={theme} setTheme={setTheme} setLang={setLang} t={t}
        onSelect={(b) => { setActiveBranch(shopId, b); setBranchSessionTick((v) => v + 1); }}
        onLogout={logoutWithBranch}
      />
    );
  }

  return (
    <>
      <BillHoldLeaveModal />
      {renderMainLayout({ activeBranch, canSeeProductCost, closeMenu, closeOrderSupplierPicker, closePriceEditor, companyFiles, currentTabLabel, customers, erpDark, erpSkin, findOrderSupplier, getOrderDisplayNo, globalSearchCan, globalSearchCanAny, goBack, handleGlobalSearchNavigate, handleLogout: logoutWithBranch, homeShopId, isDesktop, isOwner, lang, licenseAccess, licenseAccessLoading, ledgerShopId: shopId, localShop, menuOpen, minTab, notificationItems, onSwitchBranch: isOwner && branchTransferSettings?.companyFilePerBranch !== true ? switchBranchSession : undefined, onSwitchCompanyFile: isOwner ? switchCompanyFile : undefined, orderReceive, orderReceiveSaving, orders, pageMax, pmOverSales, priceEditorInputRef, priceEditorTarget, priceEditorValue, printSettingsOpen, products, profile, refreshLicenseAccess, s, saveOrderReceive, savePriceEditor, searchOrderSuppliers, selectFromMenu, selectOrderSupplierFromPicker, setLang, setLocalShop, setMinTab, setOrderReceive, setPageMax, setPriceEditorValue, setPrintSettingsOpen, setSiColorPrint, setSiShowCode, setSupplierPickerQuery, setTab, setTheme, shopId, siColorPrint, siShowCode, supplierPickerInputRef, supplierPickerQuery, supplierPickerTarget, syncState, t, tab, tabContent, tabLabelOf, th, theme, toast, unread, user, vendors, visibleTabs })}
    </>
  );
}

// ─── ROOT ────────────────────────────────────────────────────
export default function App() {
  const [lang,setLangState]=useState(loadLang());
  const setLang = (l) => { setLangState(l); saveLang(l); };
  const t = TR[lang];

  const [theme,setThemeState]=useState(loadTheme());
  const setTheme = (v) => { setThemeState(v); saveTheme(v); };
  const th = THEMES[theme]||THEMES.light;
  const s  = getStyles(th);

  const [user,setUser]=useState(null);
  const [profile,setProfile]=useState(null);
  const [shop,setShop]=useState(null);
  const [authReady,setAuthReady]=useState(false);
  const [authScreen,setAuthScreen]=useState("login");
  const [signupRole,setSignupRole]=useState(null);

  useEffect(() => {
    if (authScreen !== "signupRole" && authScreen !== "signupForm") return;
    let cancelled = false;
    (async () => {
      const online = typeof navigator !== "undefined" ? navigator.onLine : true;
      const access = await getLocalAccessStatus().catch(() => null);
      if (cancelled) return;
      if (!shouldOfferCloudSignup(access, { online })) {
        setAuthScreen("login");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authScreen]);
  const [notif,setNotif]=useState(null);
  const [profileError,setProfileError]=useState(null);
  const toastTimer=useRef(null);

  const toast = (msg,type="ok") => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setNotif({msg,type});
    toastTimer.current = setTimeout(()=>setNotif(null),3500);
  };

  const handleProfileUpdate = (patch) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      if (user?.uid) saveCachedProfile(user.uid, next);
      return next;
    });
  };

  const applyAuthResult = (result) => {
    if (!result?.user || !result?.profile) return;
    setUser(result.user);
    setProfile(result.profile);
    saveCachedProfile(result.user.uid, result.profile);

    if (result.shop?.id) {
      saveCachedShop(result.shop.id, result.shop);
      setShop(result.shop);
    } else if (result.profile.shopId) {
      let cachedShop = loadCachedShop(result.profile.shopId);
      if (!cachedShop && result.migratedFromFirebase) {
        cachedShop = {
          id: result.profile.shopId,
          companyName: result.profile.companyName || "",
          ownerName: result.profile.personName || "",
          ownerUid: result.user.uid,
          country: result.profile.country || "BD",
          area: result.profile.area || "",
          mobile: result.profile.mobile || "",
          email: result.profile.email || "",
          positions: [],
        };
        saveCachedShop(result.profile.shopId, cachedShop);
      } else if (!cachedShop) {
        cachedShop = {
          id: result.profile.shopId,
          companyName: "",
          ownerName: result.profile.personName || "",
          ownerUid: result.user.uid,
          country: "BD",
          area: "",
          mobile: "",
          email: "",
          positions: [],
        };
        saveCachedShop(result.profile.shopId, cachedShop);
      }
      setShop(cachedShop);
    }
    setProfileError(null);
    setAuthScreen("login");
  };

  const handleEmailVerificationRequired = (fbUser) => {
    setUser({
      uid: fbUser.uid,
      email: fbUser.email,
      emailVerified: false,
      reload: () => fbUser.reload(),
    });
    setProfile(null);
    setShop(null);
  };

  const handleLogout = async () => {
    clearAllActiveBranches();
    await logoutLocalAuth();
    try { await signOut(auth); } catch {}
    setUser(null);
    setProfile(null);
    setShop(null);
    setProfileError(null);
  };

  useEffect(() => {
    if (!profile?.localUserId || profile.role === "owner" || profile.shopId) return;

    let cancelled = false;

    (async () => {
      for (let attempt = 0; attempt < 12 && !cancelled; attempt++) {
        if (auth?.currentUser || (typeof navigator !== "undefined" && !navigator.onLine)) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      const repaired = await repairStaffProfileIfNeeded(profile.localUserId);
      if (cancelled || !repaired?.ok || !repaired.profile?.shopId) {
        if (repaired?.reason === "ACCOUNT_DISABLED") {
          toast(
            lang === "bn"
              ? "অ্যাকাউন্ট বন্ধ করা হয়েছে। মালিকের সাথে যোগাযোগ করুন।"
              : "This account has been disabled. Contact the owner.",
            "err"
          );
          handleLogout();
        }
        return;
      }

      setProfile(repaired.profile);
      saveCachedProfile(repaired.profile.uid, repaired.profile);
      if (repaired.shop?.id) {
        setShop(repaired.shop);
        saveCachedShop(repaired.shop.id, repaired.shop);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [profile?.localUserId, profile?.shopId, profile?.role, lang]);

  useEffect(() => {
    let cancelled = false;

    const bootTimer = setTimeout(() => { if (!cancelled) setAuthReady(true); }, 12000);
    (async () => {
      try {
        try {
          const access = await getLocalAccessStatus();
          setLicenseAccess(access);
        } catch (accessError) {
          console.warn("[S4 Auth] access status before login failed", accessError);
        } finally {
          setLicenseAccessLoading(false);
        }

        const boot = await ensureLocalAuthBootstrap();
        if (boot.shop) saveCachedShop(boot.shop.id, boot.shop);

        // Desktop/website: closing the software logs out (see auth/sessionPerRun.js).
        // Mobile APK + PWA + phone: keep the 16h sliding offline session across closes.
        if (takeFreshRunSignOut()) {
          await logoutLocalAuth();
          try { await signOut(auth); } catch {}
        }
        const restored = await restoreLocalAuthSession();
        if (cancelled) return;
        if (restored) {
          applyAuthResult(restored);
          // Older mobile logins may have null expiry — start the 16h idle clock now.
          if (keepsSlidingSession() && !restored.session?.expiresAt) {
            touchOfflineSession(new Date(Date.now() + SESSION_IDLE_MS).toISOString()).catch(() => {});
          }
        } else if (keepsSlidingSession()) {
          // The 16h mobile session expired (or there wasn't one) — clear any half-signed-in server token.
          try { await signOut(auth); } catch {}
        }
      } catch (error) {
        console.error("[S4 Auth] local session restore failed", error);
      } finally {
        clearTimeout(bootTimer);
        if (!cancelled) setAuthReady(true);
      }
    })();

    return () => { cancelled = true; clearTimeout(bootTimer); };
  }, []);

  // Mobile APK/PWA/phone: while signed in and visible, slide the 16h idle timeout forward
  // so expiry only starts after the user leaves (closed / backgrounded), not from login time.
  useEffect(() => {
    if (!user || typeof window === "undefined") return undefined;
    if (!keepsSlidingSession()) return undefined;
    const extend = () => {
      if (document.visibilityState === "visible") {
        touchOfflineSession(new Date(Date.now() + SESSION_IDLE_MS).toISOString()).catch(() => {});
      }
    };
    extend();
    const interval = setInterval(extend, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", extend);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", extend); };
  }, [user]);

  useEffect(()=>()=>{ if (toastTimer.current) clearTimeout(toastTimer.current); },[]);

  useEffect(() => {
    if (!user || !profile) return;
    runStartupUpdatePrompt({ lang, toast });
  }, [user?.uid, profile?.uid, lang]);

  if (!FIREBASE_READY||!auth||!db) return <SetupScreen t={t} lang={lang} setLang={setLang} s={s} theme={theme} setTheme={setTheme} />;

  const Notif = notif&&(
    <div style={{ ...s.notif, background:notif.type==="err"?"#450a0a":"#052e16", borderColor:notif.type==="err"?"#ef4444":"#22c55e", color:notif.type==="err"?"#ef4444":"#22c55e" }}>{notif.msg}</div>
  );

  if (!authReady) return <div style={s.root}><Header t={t} lang={lang} setLang={setLang} s={s} theme={theme} setTheme={setTheme} /><div style={{ ...s.empty, paddingTop:80 }}></div></div>;

  if (!user) {
    let screen;
    if (authScreen === "signupRole") {
      screen = (
        <SignupRolePicker
          t={t}
          lang={lang}
          setLang={setLang}
          onPick={(r) => { setSignupRole(r); setAuthScreen("signupForm"); }}
          onSwitchToLogin={() => setAuthScreen("login")}
          s={s}
          theme={theme}
          setTheme={setTheme}
        />
      );
    } else if (authScreen === "signupForm") {
      screen = (
        <SignupForm
          t={t}
          lang={lang}
          setLang={setLang}
          role={signupRole}
          onBack={() => setAuthScreen("signupRole")}
          onSwitchToLogin={() => setAuthScreen("login")}
          toast={toast}
          s={s}
          theme={theme}
          setTheme={setTheme}
          onSignupSuccess={applyAuthResult}
          onEmailVerificationRequired={handleEmailVerificationRequired}
        />
      );
    } else {
      screen = (
        <LoginScreen
          t={t}
          lang={lang}
          setLang={setLang}
          toast={toast}
          s={s}
          theme={theme}
          setTheme={setTheme}
          onLoginSuccess={applyAuthResult}
          onSwitchToSignup={() => setAuthScreen("signupRole")}
          onEmailVerificationRequired={handleEmailVerificationRequired}
        />
      );
    }
    return <>{Notif}{screen}</>;
  }

  if (user && user.emailVerified === false && !profile) {
    return (
      <>
        {Notif}
        <VerifyGate
          t={t}
          lang={lang}
          setLang={setLang}
          user={user}
          toast={toast}
          onLogout={handleLogout}
          s={s}
          theme={theme}
          setTheme={setTheme}
        />
      </>
    );
  }

  if (profile?.mustChangePassword) {
    return (
      <>
        {Notif}
        <ChangePasswordScreen
          t={t}
          lang={lang}
          setLang={setLang}
          profile={profile}
          toast={toast}
          s={s}
          theme={theme}
          setTheme={setTheme}
          onPasswordChanged={(localUser) => {
            if (!localUser?.id) return;
            const updatedProfile = buildProfileFromLocal(localUser);
            setProfile(updatedProfile);
            if (user?.uid) saveCachedProfile(user.uid, updatedProfile);
          }}
          onLogout={handleLogout}
        />
      </>
    );
  }

  if (!profile) {
    return (
      <div style={s.root}><Header t={t} lang={lang} setLang={setLang} s={s} theme={theme} setTheme={setTheme} />
        <div style={s.welcomeWrap}>
          <div style={{ ...s.authTitle, color:"#ef4444" }}>{lang==="bn"?"প্রোফাইল পাওয়া যায়নি":"Profile not found"}</div>
          <div style={{ ...s.authSub, marginBottom:8 }}>{lang==="bn"?"লগআউট করে আবার লগইন করুন":"Please logout and login again"}</div>
          {profileError&&<div style={{ fontSize:11, color:th.txtMuted, marginBottom:20 }}>{profileError}</div>}
          <button style={s.sendBtn} onClick={handleLogout}>{lang==="bn"?"লগআউট":"Logout"}</button>
        </div>
      </div>
    );
  }

  return <>{Notif}<MainApp t={t} lang={lang} setLang={setLang} user={user} profile={profile} shop={shop} toast={toast} s={s} th={th} theme={theme} setTheme={setTheme} onLogout={handleLogout} onProfileUpdate={handleProfileUpdate} /></>;
}
