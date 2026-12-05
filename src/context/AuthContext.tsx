import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase.ts';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  workspaceAccessToken: string | null;
  needsWorkspaceAuth: boolean;
  signInWithGoogle: () => Promise<string | null>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  getAccessToken: () => string | null;
  clearWorkspaceToken: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// In-memory only cache for Google Workspace OAuth access tokens (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [workspaceAccessToken, setWorkspaceAccessToken] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        if (cachedAccessToken) {
          setWorkspaceAccessToken(cachedAccessToken);
        } else if (!isSigningIn) {
          cachedAccessToken = null;
          setWorkspaceAccessToken(null);
        }

        if (nextUser.emailVerified) {
          const displayName = (
            nextUser.displayName ||
            nextUser.email?.split('@')[0] ||
            'Engineer'
          ).slice(0, 120);
          try {
            await setDoc(
              doc(db, 'userProfiles', nextUser.uid),
              {
                uid: nextUser.uid,
                displayName,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          } catch (err) {
            console.warn('Could not sync public profile to Firestore:', err);
          }

          if (nextUser.email) {
            try {
              await setDoc(
                doc(db, 'userPrivate', nextUser.uid),
                {
                  uid: nextUser.uid,
                  email: nextUser.email,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              );
            } catch (err) {
              console.warn('Could not sync private profile to Firestore:', err);
            }
          }
        }
      } else {
        cachedAccessToken = null;
        setWorkspaceAccessToken(null);
      }
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<string | null> => {
    setAuthError(null);
    isSigningIn = true;
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      cachedAccessToken = token;
      setWorkspaceAccessToken(token);
      if (!token) {
        setAuthError('Signed in, but no Google Workspace OAuth access token was returned.');
      }
      return token;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
      if (msg.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, 'userProfiles');
      }
      return null;
    } finally {
      isSigningIn = false;
    }
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    cachedAccessToken = null;
    setWorkspaceAccessToken(null);
    await firebaseSignOut(auth);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken();
  }, []);

  const getAccessToken = useCallback((): string | null => {
    return cachedAccessToken;
  }, []);

  const clearWorkspaceToken = useCallback(() => {
    cachedAccessToken = null;
    setWorkspaceAccessToken(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authError,
        workspaceAccessToken,
        needsWorkspaceAuth: !user || !workspaceAccessToken,
        signInWithGoogle,
        signOut,
        getIdToken,
        getAccessToken,
        clearWorkspaceToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
