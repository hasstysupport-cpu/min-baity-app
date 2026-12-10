import { createContext, useContext, useEffect, useMemo, useState } from 'react';

import { supabase } from './supabase';
import { phoneToEmail } from './constants';
import { registerForPush } from './push';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session ?? null);
      setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
    });

    return () => {
      alive = false;
      subscription?.subscription?.unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    let alive = true;

    if (!session?.user?.id) {
      setProfile(null);
      return () => {
        alive = false;
      };
    }

    supabase
      .from('profiles')
      .select('id, full_name, phone, role, avatar_url, is_bot')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setProfile(data ?? null);
      });

    registerForPush(session.user.id);

    return () => {
      alive = false;
    };
  }, [session?.user?.id]);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading,
      isAdmin: profile?.role === 'admin',
      signIn: async (phone, password) => {
        const { error } = await supabase.auth.signInWithPassword({
          email: phoneToEmail(phone),
          password,
        });
        if (error) throw error;
      },
      signUp: async (phone, password, fullName) => {
        const { data, error } = await supabase.auth.signUp({
          email: phoneToEmail(phone),
          password,
          options: { data: { phone, full_name: fullName } },
        });
        if (error) throw error;
        return data;
      },
      signOut: async () => {
        await supabase.auth.signOut();
        setProfile(null);
      },
      refreshProfile: async () => {
        if (!session?.user?.id) return null;
        const { data } = await supabase
          .from('profiles')
          .select('id, full_name, phone, role, avatar_url, is_bot')
          .eq('id', session.user.id)
          .maybeSingle();
        setProfile(data ?? null);
        return data;
      },
    }),
    [session, profile, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
