import "./globals.css";

export const metadata = {
  title: "Street Vendor Sales Diary",
  description: "MUKAMAUYISENGALea - 223018803",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning className="bg-slate-50 text-slate-900 min-h-screen">
        {children}
      </body>
    </html>
  );
}