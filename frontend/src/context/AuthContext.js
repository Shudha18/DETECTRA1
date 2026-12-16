import React, { createContext, useState, useEffect, useCallback } from 'react';
import authService from '../services/auth.service';
import { getAuthCapabilities } from '../services/authCapabilities';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [role, setRole] = useState(null);
  const [permissions, setPermissions] = useState([]);

  useEffect(() => {
    const storedUser = localStorage.getItem('user');
    const storedToken = localStorage.getItem('token');

    if (storedUser && storedToken) {
      try {
        const parsedUser = JSON.parse(storedUser);
        setUser(parsedUser);
        setToken(storedToken);
        setRole(parsedUser.role);
        setPermissions(parsedUser.permissions || []);
        setIsAuthenticated(true);
      } catch {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      }
    }
    setLoading(false);

    // Ask the server which sign-in methods this deployment really has, while the
    // person is still reading the page. By the time they reach a submit button
    // the answer is cached, so choosing between the native and Firebase paths
    // costs nothing — instead of the sign-in itself waiting on a round trip to
    // find out something it could not know. Failures are deliberately ignored:
    // the module already falls back to the native path, and auth must not depend
    // on this succeeding.
    getAuthCapabilities().catch(() => {});
  }, []);

  const handleAuth = useCallback((authData) => {
    const { token: newToken, user: userData } = authData;
    localStorage.setItem('token', newToken);
    localStorage.setItem('user', JSON.stringify(userData));
    setToken(newToken);
    setUser(userData);
    setRole(userData.role);
    setPermissions(userData.permissions || []);
    setIsAuthenticated(true);
  }, []);

  const login = useCallback(async (email, password) => {
    setLoading(true);
    try {
      const response = await authService.login(email, password);
      handleAuth(response);
      return response;
    } catch (error) {
      throw error;
    } finally {
      setLoading(false);
    }
  }, [handleAuth]);

  const register = useCallback(async (data) => {
    setLoading(true);
    try {
      const response = await authService.register(data);
      handleAuth(response);
      return response;
    } catch (error) {
      throw error;
    } finally {
      setLoading(false);
    }
  }, [handleAuth]);

  const registerWomenSafety = useCallback(async (data) => {
    setLoading(true);
    try {
      const response = await authService.registerWomenSafety(data);
      handleAuth(response);
      return response;
    } catch (error) {
      throw error;
    } finally {
      setLoading(false);
    }
  }, [handleAuth]);

  /**
   * Women Safety sign-in.
   *
   * Reuses the same token/user bookkeeping as login(), so a woman signed in here
   * is an ordinary authenticated session and every existing guard keeps working.
   * The only difference is the credential path: it accepts a mobile number and
   * the server refuses any account that is not a WOMEN_USER.
   */
  const loginWomenSafety = useCallback(async (identifier, password) => {
    setLoading(true);
    try {
      const response = await authService.loginWomenSafety(identifier, password);
      handleAuth(response);
      return response;
    } finally {
      setLoading(false);
    }
  }, [handleAuth]);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      // Ignore errors
    } finally {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      setToken(null);
      setUser(null);
      setIsAuthenticated(false);
      setRole(null);
      setPermissions([]);
    }
  }, []);

  const verifyMFA = useCallback(async (uid, code) => {
    setLoading(true);
    try {
      const response = await authService.verifyMFA(uid, code);
      handleAuth(response);
      return response;
    } catch (error) {
      throw error;
    } finally {
      setLoading(false);
    }
  }, [handleAuth]);

  const refreshToken = useCallback(async () => {
    try {
      const response = await authService.refreshToken();
      handleAuth(response);
      return response;
    } catch (error) {
      throw error;
    }
  }, [handleAuth]);

  const hasPermission = useCallback((permission) => {
    if (role === 'SUPER_ADMIN') return true;
    return permissions.includes(permission);
  }, [role, permissions]);

  const hasAnyPermission = useCallback((perms) => {
    if (role === 'SUPER_ADMIN') return true;
    return perms.some((p) => permissions.includes(p));
  }, [role, permissions]);

  const value = {
    user,
    token,
    loading,
    isAuthenticated,
    role,
    permissions,
    login,
    loginWomenSafety,
    register,
    registerWomenSafety,
    logout,
    verifyMFA,
    refreshToken,
    hasPermission,
    hasAnyPermission,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
