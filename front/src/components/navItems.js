// AOS26: the owner menu (S-00), in the order of the sitemap.
// `icon` is the Figma icon name; `module` says which module builds the real page.
export const navItems = [
  { path: '/', label: 'Dashboard', icon: 'dashboard', module: 'M03' },
  { path: '/academies', label: 'Academies', icon: 'academy', module: 'M04' },
  { path: '/packages', label: 'Packages', icon: 'package', module: 'M05' },
  { path: '/payments', label: 'Payments', icon: 'rupee', module: 'M06' },
  { path: '/questions', label: 'Question bank', icon: 'book', module: 'M08' },
  { path: '/assessments', label: 'Assessments', icon: 'check-circle', module: 'M08' },
  { path: '/students', label: 'Students', icon: 'users', module: 'M09' },
  { path: '/competitions', label: 'Competitions', icon: 'trophy', module: 'M10' },
  { path: '/settings', label: 'Settings', icon: 'settings', module: 'M07' },
];
