import { createContext, useContext, useEffect, useMemo, useState } from 'react';

import { supabase } from './supabase';
import { phoneToEmail } from './constants';
import { registerForPush } from './push';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  // The driver row behind this account, if there is one. Driver identity in this
  // app is the approved providers row, not the profile role: a customer can be
  // approved as a driver without his role ever changing, and the guard used to
  // read only the role and bounce him out of driver mode.
  const [driver, setDriver] = useState(null);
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
      setDriver(null);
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

    supabase
      .from('providers')
      .select('id, name, status, vehicle_type, plate')
      .eq('owner_id', session.user.id)
      .eq('type', 'driver')
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setDriver(data ?? null);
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
      driver,
      loading,
      isAdmin: profile?.role === 'admin',
      // What the driver screens are gated on: his own role, or an approved
      // driver row on this account.
      isDriver: profile?.role === 'driver' || driver?.status === 'approved',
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
        setDriver(null);
      },
      refreshProfile: async () => {
        if (!session?.user?.id) return null;
        const { data } = await supabase
          .from('profiles')
          .select('id, full_name, phone, role, avatar_url, is_bot')
          .eq('id', session.user.id)
          .maybeSingle();
        setProfile(data ?? null);
        const { data: row } = await supabase
          .from('providers')
          .select('id, name, status, vehicle_type, plate')
          .eq('owner_id', session.user.id)
          .eq('type', 'driver')
          .maybeSingle();
        setDriver(row ?? null);
        return data;
      },
    }),
    [session, profile, driver, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
