import React, {createContext, useContext, useEffect, useState} from 'react';
import {api} from './services/api.js';
import {DEFAULT_TIMEZONE} from './utils/calendar.js';

export const TimezoneContext = createContext(DEFAULT_TIMEZONE);
export const TimezoneUpdateContext = createContext(() => {});

export function useTimezone() {
  return useContext(TimezoneContext);
}

export function TimezoneProvider({children}) {
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);

  useEffect(() => {
    let active = true;
    api.profile()
      .then(profile => {
        if (active && profile?.timezone) setTimezone(profile.timezone);
      })
      .catch(() => {
        if (active) {
          const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
          if (localTimezone) setTimezone(localTimezone);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return <TimezoneUpdateContext.Provider value={setTimezone}>
    <TimezoneContext.Provider value={timezone}>{children}</TimezoneContext.Provider>
  </TimezoneUpdateContext.Provider>;
}
