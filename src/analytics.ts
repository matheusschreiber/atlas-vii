/** Vercel Web Analytics: page views for both pages (landing and game). */
import { inject } from '@vercel/analytics';

inject({ mode: import.meta.env.DEV ? 'development' : 'production' });
