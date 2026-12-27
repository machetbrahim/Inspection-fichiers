import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  Book,
  BookPage,
  Finding,
  OWNER_EMAIL,
  Revision,
  StudioNotification,
  SvgOverlayLabel,
  TeamMember,
  UserRole,
  VisualAsset,
  WorkflowState,
} from '../types';

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

export async function ensureUserProfile(user: User): Promise<UserRole> {
  const isOwner = user.emailVerified && user.email?.toLowerCase() === OWNER_EMAIL;
  const userRef = doc(db, 'users', user.uid);
  const privRef = doc(db, 'users', user.uid, 'private', 'info');

  let role: UserRole = isOwner ? 'owner' : 'member';
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        displayName: (user.displayName || (isOwner ? 'Ibrahim Machet' : 'Studio Member')).slice(0, 120),
        photoURL: (user.photoURL || '').slice(0, 600),
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = snap.data();
      role = isOwner ? 'owner' : ((data.role as UserRole) || 'member');
    }

    if (user.email) {
      await setDoc(
        privRef,
        { email: user.email.slice(0, 200), updatedAt: serverTimestamp() },
        { merge: true }
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
  return role;
}

export async function listBooks(uid: string): Promise<Book[]> {
  try {
    const q = query(
      collection(db, 'books'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Book, 'id'>) }));
  } catch (err) {
    // Fallback without orderBy if composite index is still building
    try {
      const q2 = query(collection(db, 'books'), where('ownerId', '==', uid), limit(100));
      const snap = await getDocs(q2);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Book, 'id'>) }));
    } catch (inner) {
      handleFirestoreError(inner, OperationType.LIST, 'books');
    }
  }
}

export async function createBookProject(
  uid: string,
  actorName: string,
  payload: Omit<Book, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  pagesMeta: {
    pageNumber: number;
    widthPt: number;
    heightPt: number;
    extractedText: string;
    fonts: string[];
    imageCount: number;
  }[]
): Promise<Book> {
  const bookId = makeId('book');
  const bookRef = doc(db, 'books', bookId);

  const bookData = {
    ownerId: uid,
    title: payload.title.slice(0, 200),
    subtitle: payload.subtitle.slice(0, 240),
    author: payload.author.slice(0, 140),
    subject: payload.subject.slice(0, 80),
    gradeLevel: payload.gradeLevel.slice(0, 60),
    market: payload.market,
    language: payload.language,
    pageFormat: payload.pageFormat,
    standards: payload.standards.slice(0, 10).map((s) => s.slice(0, 120)),
    workflowState: payload.workflowState,
    pageCount: Math.max(0, Math.min(2000, payload.pageCount)),
    inspectedPageCount: 0,
    totalFindings: 0,
    confirmedErrors: 0,
    pdfFileId: payload.pdfFileId.slice(0, 160),
    originalFileName: payload.originalFileName.slice(0, 260),
    pageWidthPt: payload.pageWidthPt,
    pageHeightPt: payload.pageHeightPt,
    templateStyle: payload.templateStyle.slice(0, 80),
    assignedToName: payload.assignedToName.slice(0, 120),
    driveFolder: payload.driveFolder.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(bookRef, bookData);

    // Commit page docs in batches (Firestore limit 500 ops per batch)
    for (let i = 0; i < pagesMeta.length; i += 200) {
      const batch = writeBatch(db);
      for (const p of pagesMeta.slice(i, i + 200)) {
        const pageId = `page_${String(p.pageNumber).padStart(4, '0')}`;
        batch.set(doc(db, 'books', bookId, 'pages', pageId), {
          ownerId: uid,
          bookId,
          pageNumber: p.pageNumber,
          widthPt: p.widthPt,
          heightPt: p.heightPt,
          extractedText: p.extractedText.slice(0, 23900),
          correctedText: p.extractedText.slice(0, 23900),
          fonts: p.fonts.slice(0, 15).map((f) => f.slice(0, 120)),
          imageCount: Math.max(0, Math.min(500, p.imageCount)),
          inspectionStatus: 'PENDING',
          lastError: '',
          redesignTemplate: p.pageNumber === 1 ? 'chapter-opening' : 'lesson',
          appliedVisualUrl: '',
          appliedVisualTitle: '',
          svgOverlayLabels: [],
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await addRevision(uid, bookId, actorName, 'Project Owner', 'Project Created', `Imported ${payload.originalFileName} (${payload.pageCount} pages, ${payload.market} market).`, payload.workflowState);
    await createNotification(uid, actorName, 'system', 'New BUILD project created', `${payload.title} is ready for Gemini Vision inspection.`, bookId);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `books/${bookId}`);
  }

  return { id: bookId, ...bookData };
}

export async function updateBookFields(bookId: string, fields: Partial<Book>) {
  try {
    const allowed: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const keys = [
      'title',
      'subtitle',
      'author',
      'subject',
      'gradeLevel',
      'market',
      'language',
      'pageFormat',
      'standards',
      'workflowState',
      'pageCount',
      'inspectedPageCount',
      'totalFindings',
      'confirmedErrors',
      'templateStyle',
      'assignedToName',
      'driveFolder',
    ] as const;
    for (const k of keys) {
      if (k in fields && fields[k] !== undefined) {
        allowed[k] = fields[k];
      }
    }
    await updateDoc(doc(db, 'books', bookId), allowed);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `books/${bookId}`);
  }
}

export async function deleteBookProject(bookId: string, uid: string) {
  try {
    const pages = await listBookPages(bookId, uid);
    const findings = await listBookFindings(bookId, uid);
    const batch = writeBatch(db);
    for (const p of pages.slice(0, 200)) batch.delete(doc(db, 'books', bookId, 'pages', p.id));
    for (const f of findings.slice(0, 200)) batch.delete(doc(db, 'books', bookId, 'findings', f.id));
    batch.delete(doc(db, 'books', bookId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `books/${bookId}`);
  }
}

export async function listBookPages(bookId: string, uid: string): Promise<BookPage[]> {
  try {
    const q = query(
      collection(db, 'books', bookId, 'pages'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BookPage, 'id'>) }))
      .sort((a, b) => a.pageNumber - b.pageNumber);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `books/${bookId}/pages`);
  }
}

export async function updateBookPage(
  bookId: string,
  pageNumber: number,
  updates: {
    correctedText?: string;
    inspectionStatus?: BookPage['inspectionStatus'];
    lastError?: string;
    redesignTemplate?: string;
    appliedVisualUrl?: string;
    appliedVisualTitle?: string;
    svgOverlayLabels?: SvgOverlayLabel[];
  }
) {
  const pageId = `page_${String(pageNumber).padStart(4, '0')}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.correctedText !== undefined) payload.correctedText = updates.correctedText.slice(0, 23900);
    if (updates.inspectionStatus !== undefined) payload.inspectionStatus = updates.inspectionStatus;
    if (updates.lastError !== undefined) payload.lastError = updates.lastError.slice(0, 490);
    if (updates.redesignTemplate !== undefined) payload.redesignTemplate = updates.redesignTemplate.slice(0, 80);
    if (updates.appliedVisualUrl !== undefined) payload.appliedVisualUrl = updates.appliedVisualUrl.slice(0, 600);
    if (updates.appliedVisualTitle !== undefined) payload.appliedVisualTitle = updates.appliedVisualTitle.slice(0, 200);
    if (updates.svgOverlayLabels !== undefined) payload.svgOverlayLabels = updates.svgOverlayLabels.slice(0, 12);
    await updateDoc(doc(db, 'books', bookId, 'pages', pageId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `books/${bookId}/pages/${pageId}`);
  }
}

export async function listBookFindings(bookId: string, uid: string): Promise<Finding[]> {
  try {
    const q = query(
      collection(db, 'books', bookId, 'findings'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Finding, 'id'>) }))
      .sort((a, b) => a.pageNumber - b.pageNumber);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `books/${bookId}/findings`);
  }
}

export async function createFinding(
  uid: string,
  bookId: string,
  f: Omit<Finding, 'id' | 'ownerId' | 'bookId' | 'createdAt' | 'updatedAt'>
): Promise<Finding> {
  const findingId = makeId('fnd');
  const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, Number.isFinite(n) ? n : 0));
  const data = {
    ownerId: uid,
    bookId,
    pageNumber: Math.max(1, Math.min(2000, Math.round(f.pageNumber))),
    category: f.category,
    classification: f.classification,
    severity: f.severity,
    confidence: Math.round(clamp(f.confidence)),
    title: (f.title || 'Inspection Finding').slice(0, 200),
    description: (f.description || '').slice(0, 2400),
    originalContent: (f.originalContent || '').slice(0, 1900),
    proposedCorrection: (f.proposedCorrection || '').slice(0, 1900),
    recommendedAction: (f.recommendedAction || '').slice(0, 580),
    bboxX: clamp(f.bboxX),
    bboxY: clamp(f.bboxY),
    bboxW: clamp(f.bboxW, 2, 100),
    bboxH: clamp(f.bboxH, 2, 100),
    status: f.status,
    comment: (f.comment || '').slice(0, 980),
    reviewerName: (f.reviewerName || '').slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'books', bookId, 'findings', findingId), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `books/${bookId}/findings/${findingId}`);
  }
  return { id: findingId, ...data };
}

export async function updateFinding(
  bookId: string,
  findingId: string,
  updates: Partial<Pick<Finding, 'status' | 'proposedCorrection' | 'comment' | 'reviewerName' | 'classification'>>
) {
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.proposedCorrection !== undefined) payload.proposedCorrection = updates.proposedCorrection.slice(0, 1900);
    if (updates.comment !== undefined) payload.comment = updates.comment.slice(0, 980);
    if (updates.reviewerName !== undefined) payload.reviewerName = updates.reviewerName.slice(0, 120);
    if (updates.classification !== undefined) payload.classification = updates.classification;
    await updateDoc(doc(db, 'books', bookId, 'findings', findingId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `books/${bookId}/findings/${findingId}`);
  }
}

export async function listRevisions(bookId: string, uid: string): Promise<Revision[]> {
  try {
    const q = query(
      collection(db, 'books', bookId, 'revisions'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Revision, 'id'>) }))
      .reverse();
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `books/${bookId}/revisions`);
  }
}

export async function addRevision(
  uid: string,
  bookId: string,
  actorName: string,
  actorRole: string,
  action: string,
  summary: string,
  workflowState: WorkflowState
) {
  const revId = makeId('rev');
  try {
    await setDoc(doc(db, 'books', bookId, 'revisions', revId), {
      ownerId: uid,
      bookId,
      actorName: actorName.slice(0, 120),
      actorRole: actorRole.slice(0, 60),
      action: action.slice(0, 120),
      summary: summary.slice(0, 980),
      workflowState,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `books/${bookId}/revisions/${revId}`);
  }
}

export async function listVisualAssets(uid: string): Promise<VisualAsset[]> {
  try {
    const q = query(
      collection(db, 'visualLibrary'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VisualAsset, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'visualLibrary');
  }
}

export async function createVisualAsset(
  uid: string,
  asset: Omit<VisualAsset, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<VisualAsset> {
  const visualId = makeId('vis');
  const data = {
    ownerId: uid,
    bookId: (asset.bookId || '').slice(0, 128),
    bookTitle: (asset.bookTitle || '').slice(0, 200),
    pageNumber: Math.max(0, Math.min(2000, Math.round(asset.pageNumber))),
    title: asset.title.slice(0, 200),
    concept: (asset.concept || '').slice(0, 300),
    subject: (asset.subject || 'Science').slice(0, 80),
    gradeLevel: (asset.gradeLevel || 'Grades 9–12').slice(0, 60),
    market: asset.market,
    visualStyle: (asset.visualStyle || 'Photorealistic 3D Scientific Illustration').slice(0, 120),
    prompt: asset.prompt.slice(0, 3950),
    modelUsed: asset.modelUsed.slice(0, 120),
    imageUrl: asset.imageUrl.slice(0, 600),
    approvalStatus: asset.approvalStatus,
    versionNumber: Math.max(1, Math.min(999, asset.versionNumber || 1)),
    svgOverlayLabels: (asset.svgOverlayLabels || []).slice(0, 12),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'visualLibrary', visualId), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `visualLibrary/${visualId}`);
  }
  return { id: visualId, ...data };
}

export async function updateVisualAsset(
  visualId: string,
  updates: Partial<Pick<VisualAsset, 'approvalStatus' | 'prompt' | 'title' | 'bookId' | 'bookTitle' | 'pageNumber' | 'svgOverlayLabels'>>
) {
  try {
    await updateDoc(doc(db, 'visualLibrary', visualId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `visualLibrary/${visualId}`);
  }
}

export async function deleteVisualAsset(visualId: string) {
  try {
    await deleteDoc(doc(db, 'visualLibrary', visualId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `visualLibrary/${visualId}`);
  }
}

export async function listTeamMembers(uid: string): Promise<TeamMember[]> {
  try {
    const q = query(collection(db, 'teamMembers'), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeamMember, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'teamMembers');
  }
}

export async function addTeamMember(
  uid: string,
  member: Omit<TeamMember, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<TeamMember> {
  const memberId = makeId('tm');
  const data = {
    ownerId: uid,
    displayName: member.displayName.slice(0, 120),
    email: member.email.slice(0, 200),
    role: member.role,
    department: member.department.slice(0, 120),
    status: member.status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'teamMembers', memberId), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `teamMembers/${memberId}`);
  }
  return { id: memberId, ...data };
}

export async function updateTeamMember(
  memberId: string,
  updates: Partial<Pick<TeamMember, 'displayName' | 'role' | 'department' | 'status'>>
) {
  try {
    await updateDoc(doc(db, 'teamMembers', memberId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teamMembers/${memberId}`);
  }
}

export async function deleteTeamMember(memberId: string) {
  try {
    await deleteDoc(doc(db, 'teamMembers', memberId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `teamMembers/${memberId}`);
  }
}

export async function listNotifications(uid: string): Promise<StudioNotification[]> {
  try {
    const q = query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudioNotification, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

export async function createNotification(
  recipientUid: string,
  actorName: string,
  type: StudioNotification['type'],
  title: string,
  message: string,
  bookId: string
) {
  const notifId = makeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      recipientUid,
      actorName: actorName.slice(0, 120),
      type,
      title: title.slice(0, 160),
      message: message.slice(0, 580),
      bookId: bookId.slice(0, 128),
      read: false,
      deliveryStatus: 'Delivered',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${notifId}`);
  }
}

export async function markNotificationRead(notifId: string) {
  try {
    await updateDoc(doc(db, 'notifications', notifId), {
      read: true,
      deliveryStatus: 'Read',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
  }
}
