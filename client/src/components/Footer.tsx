import { Link } from "wouter";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

export default function Footer() {
  useUiLanguage();
  return (
    <footer className="mt-12 pt-8 border-t !border-gray-300">
      <div className="container mx-auto px-4 py-6 !bg-white backdrop-blur rounded-lg shadow-sm">
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 text-sm !text-black">
          <div className="flex flex-col md:flex-row items-center gap-4">
            <span className="font-medium !text-black">{uiText("© 2025 MyKliq")}</span>
            <div className="flex flex-col items-center gap-2">
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 sm:gap-x-4">
                <Link href="/privacy-policy" className="font-medium hover:underline transition-all text-xs sm:text-sm whitespace-nowrap !text-black">
                  {uiText("Privacy Policy")}
                </Link>
                <Link href="/terms-of-use" className="font-medium hover:underline transition-all text-xs sm:text-sm whitespace-nowrap !text-black">
                  {uiText("Terms of Use")}
                </Link>
                <Link href="/disclaimer" className="font-medium hover:underline transition-all text-xs sm:text-sm whitespace-nowrap !text-black">
                  {uiText("Disclaimer")}
                </Link>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 sm:gap-x-4">
                <Link href="/community-guidelines" className="font-medium hover:underline transition-all text-xs sm:text-sm whitespace-nowrap !text-black">
                  {uiText("Community Guidelines")}
                </Link>
                <Link href="/child-safety" className="font-medium hover:underline transition-all text-xs sm:text-sm whitespace-nowrap !text-black">
                  {uiText("Child Safety")}
                </Link>
                <Link href="/contact-us" className="font-medium hover:underline transition-all text-xs sm:text-sm whitespace-nowrap !text-black" data-testid="link-contact-us">
                  {uiText("Contact Us")}
                </Link>
              </div>
            </div>
          </div>
          <div className="text-center md:text-right">
            <p className="max-w-md !text-black">
              {uiText("By using MyKliq, you agree to our terms of service and privacy policy. Content shared is subject to community guidelines.")}
            </p>
          </div>
        </div>
        
        {/* Futureshock Holdings Link */}
        <div className="text-center mt-4 pt-4 border-t !border-gray-300 !text-black">
          <a 
            href="https://futureshockholdings.com" 
            target="_blank" 
            rel="noopener noreferrer"
            className="text-sm font-medium hover:underline transition-all !text-black"
          >
            {uiText("Owned and Operated by Futureshock Holdings, LLC")}
          </a>
        </div>
      </div>
    </footer>
  );
}