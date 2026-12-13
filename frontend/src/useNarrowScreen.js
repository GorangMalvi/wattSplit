import { useEffect, useState } from 'react';

// Phones and narrow windows (below Tailwind's md breakpoint). Tables with inputs
// switch to one card per row there, so nothing scrolls sideways.
const QUERY = '(max-width: 767px)';

export default function useNarrowScreen() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(QUERY).matches);

  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return narrow;
}
