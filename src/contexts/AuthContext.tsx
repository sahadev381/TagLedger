import React, {createContext, useContext, useEffect, useState} from 'react';
import {
  auth,
  createUserWithEmailAndPassword,
  LocalUser,
  onAuthStateChanged,
  restoreSession,
  signInWithEmailAndPassword,
  signOut as localSignOut,
} from '../lib/localAuth';
import {doc, getDoc, serverTimestamp, setDoc} from '../lib/localdb';
import {db, handleFirestoreError, OperationType} from '../lib/firebase';
import {BOOTSTRAPPED_ADMIN_EMAIL, UserProfile, UserRole} from '../types';

interface AuthContextValue {
  user: LocalUser | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  authReady: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [user, setUser] = useState<LocalUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let unsubscribe: () => void = () => {};
    let cancelled = false;

    void restoreSession().then(() => {
      if (cancelled) return;
      unsubscribe = onAuthStateChanged(auth, async (localUser) => {
        setAuthError(null);
        if (!localUser) {
          setUser(null);
          setProfile(null);
          setIsAdmin(false);
          setAuthReady(true);
          return;
        }

        setUser(localUser);

        try {
          const isBootstrapped =
            localUser.emailVerified === true &&
            localUser.email === BOOTSTRAPPED_ADMIN_EMAIL;

          let adminFlag = isBootstrapped;
          if (!adminFlag) {
            try {
              const adminSnap = await getDoc(doc(db, 'admins', localUser.uid));
              adminFlag = adminSnap.exists();
            } catch {
              adminFlag = false;
            }
          }
          setIsAdmin(adminFlag);

          const userRef = doc(db, 'users', localUser.uid);
          const snap = await getDoc(userRef);

          if (!snap.exists()) {
            const initialRole: UserRole = adminFlag ? 'admin' : 'staff';
            const newProfile = {
              uid: localUser.uid,
              email: localUser.email || 'user@example.com',
              displayName: (localUser.displayName || localUser.email?.split('@')[0] || 'Team Member').slice(0, 100),
              photoURL: (localUser.photoURL || '').slice(0, 500),
              department: adminFlag ? 'IT Operations' : 'Field Support',
              role: initialRole,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(userRef, newProfile);
            setProfile({
              uid: newProfile.uid,
              email: newProfile.email,
              displayName: newProfile.displayName,
              photoURL: newProfile.photoURL,
              department: newProfile.department,
              role: initialRole,
            });
          } else {
            const data = snap.data() as UserProfile;
            const resolvedAdmin = adminFlag || data.role === 'admin';
            setIsAdmin(resolvedAdmin && (isBootstrapped || adminFlag));
            setProfile({
              ...data,
              role: adminFlag ? 'admin' : data.role,
            });
          }
        } catch (error) {
          if (error instanceof Error && error.message.includes('the client is offline')) {
            setProfile({
              uid: localUser.uid,
              email: localUser.email || '',
              displayName: localUser.displayName || 'Offline User',
              photoURL: localUser.photoURL || '',
              department: 'Field Support',
              role: localUser.email === BOOTSTRAPPED_ADMIN_EMAIL ? 'admin' : 'staff',
            });
          } else {
            try {
              handleFirestoreError(error, OperationType.GET, `users/${localUser.uid}`);
            } catch (wrapped) {
              setAuthError(wrapped instanceof Error ? wrapped.message : 'Unable to load account profile.');
            }
          }
        } finally {
          setAuthReady(true);
        }
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Sign-in failed. Please try again.');
    }
  };

  const register = async (email: string, password: string, displayName: string) => {
    setAuthError(null);
    try {
      await createUserWithEmailAndPassword(auth, email, password, displayName);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Could not create account.');
    }
  };

  const signOut = async () => {
    await localSignOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{user, profile, isAdmin, authReady, authError, signIn, register, signOut}}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
