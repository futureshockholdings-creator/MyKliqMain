import { Link } from "wouter";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

export default function Footer() {
  useUiLanguage();
  return (
    <footer className="mt-4 pt-3 border-t !border-gray-300">
      <div className="container mx-auto px-3 py-2.5 !bg-white backdrop-blur rounded-lg shadow-sm">
        <div className="flex flex-col md:flex-row justify-between items-center gap-1.5 text-[11px] sm:text-xs leading-snug !text-black">
          <div className="flex flex-col items-center md:items-start gap-1">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-0.5">
              <Link href="/privacy-policy" className="font-medium hover:underline transition-all whitespace-nowrap !text-black">
                {uiText("Privacy Policy")}
              </Link>
              <Link href="/terms-of-use" className="font-medium hover:underline transition-all whitespace-nowrap !text-black">
                {uiText("Terms of Use")}
              </Link>
              <Link href="/disclaimer" className="font-medium hover:underline transition-all whitespace-nowrap !text-black">
                {uiText("Disclaimer")}
              </Link>
            </div>
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-0.5">
              <Link href="/community-guidelines" className="font-medium hover:underline transition-all whitespace-nowrap !text-black">
                {uiText("Community Guidelines")}
              </Link>
              <Link href="/child-safety" className="font-medium hover:underline transition-all whitespace-nowrap !text-black">
                {uiText("Child Safety")}
              </Link>
              <Link href="/contact-us" className="font-medium hover:underline transition-all whitespace-nowrap !text-black" data-testid="link-contact-us">
                {uiText("Contact Us")}
              </Link>
            </div>
          </div>
          <div className="text-center md:text-right">
            <p className="max-w-md text-[10px] sm:text-[11px] leading-tight !text-black">
              {uiText("By using MyKliq, you agree to our terms of service and privacy policy. Content shared is subject to community guidelines.")}
            </p>
          </div>
        </div>
        
        {/* Copyright & Futureshock Holdings Link */}
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center mt-1.5 pt-1.5 border-t !border-gray-200 text-[10px] sm:text-[11px] !text-black">
          <span className="font-medium !text-black">{uiText("© 2025 MyKliq")}</span>
          <span aria-hidden="true" className="!text-gray-400">·</span>
          <a 
            href="https://futureshockholdings.com" 
            target="_blank" 
            rel="noopener noreferrer"
            className="font-medium hover:underline transition-all !text-black"
          >
            {uiText("Owned and Operated by Futureshock Holdings, LLC")}
          </a>
        </div>
      </div>
    </footer>
  );
}