export type UserRole = 'admin' | 'regional_coordinator' | 'coordinator' | 'pastor' | 'member' | 'formador' | 'ministry_coordinator' | 'nucleo';

export interface UserAffiliation {
  groupId?: string;
  missionId?: string;
  role: UserRole;
  groupName?: string;
  missionName?: string;
}

export interface Mission {
  id: string;
  name: string;
  regional?: string;
  coordinatorId?: string;
  createdAt: any;
}

export interface Group {
  id: string;
  name: string;
  joinCode: string;
  leaderId: string;
  leaderRole?: string; // Pastor, Núcleo, Formador Comunitário, Formador Assistente
  missionId: string;
  regional?: string;
  type: 'grupo' | 'celula' | 'ministério';
  createdAt: any;
}

export interface UserProfile {
  uid: string;
  displayName: string | null;
  email: string;
  photoURL: string | null;
  role: UserRole;
  missionId?: string;
  regional?: string;
  groupId?: string;
  affiliations?: UserAffiliation[];
  phone?: string;
  birthDate?: any;
  status?: MemberStatus;
  memberType?: MemberType;
  instagram?: string;
  formativeLevel?: FormativeLevel;
  createdAt: any;
}

export interface AccessCode {
  id: string;
  code: string;
  role: UserRole;
  missionId?: string;
  regional?: string;
  groupId?: string;
  usedBy?: string[];
  maxUses?: number;
  createdAt: any;
}

export type MemberStatus = 'frequente' | 'flutuante' | 'evadido' | 'desligado';
export type MemberType = 'obra' | 'CV' | 'CAL';
export type FormativeLevel = 'P1' | 'P2' | 'D1' | 'D2' | 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'T8' | 'T9' | 'Definitivo';

export const FORMATIVE_LEVELS_CAL = ['P1', 'P2'];
export const FORMATIVE_LEVELS_CV = ['D1', 'D2', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'Definitivo'];

export interface Member {
  id: string;
  name: string;
  phone?: string;
  photoURL?: string | null;
  birthDate?: any;
  status: MemberStatus;
  type: MemberType;
  formativeLevel?: FormativeLevel;
  role?: string;
  instagram?: string;
  groupId: string;
  ministryId?: string;
  missionId?: string;
  regional?: string;
  joinedAt?: any;
}

export type MeetingType = 'formação' | 'oração' | 'assembleia' | 'convivência/lazer';

export interface Meeting {
  id: string;
  date: any;
  theme: string;
  type: MeetingType;
  description?: string;
  preacher?: string;
  preacherId?: string;
  groupId: string;
  missionId?: string;
  regional?: string;
  ministryId?: string;
  attendance: string[]; // memberIds
  links?: string[];
  videoUrls?: string[];
}

export interface Communion {
  id: string;
  date: any;
  month: string; // Format: YYYY-MM
  memberId: string;
  type: 'comunhão de bens';
  groupId: string;
  missionId?: string;
  regional?: string;
  ministryId?: string;
  description?: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

