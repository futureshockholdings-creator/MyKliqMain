import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Link } from "wouter";
import { useSignupSteps } from "@/hooks/useSignupSteps";
import { useInstallBannerInset } from "@/hooks/useInstallBannerInset";
import { ArrowLeft, User, Calendar, Phone, Mail } from "lucide-react";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import Footer from "@/components/Footer";

export default function Signup() {
  useUiLanguage();
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { currentStep, goToStep, goBack: handlePreviousStep } = useSignupSteps();
  const installBannerInset = useInstallBannerInset();
  const [inviteCode, setInviteCode] = useState<string | null>(null);

  // Get invite code from URL params
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('inviteCode');
    if (code) {
      setInviteCode(code);
    }
  }, []);

  // Basic profile fields - required for signup
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [bio, setBio] = useState("");
  const [kliqName, setKliqName] = useState("My Kliq");
  const [birthdate, setBirthdate] = useState("");

  // Security setup fields - required for signup
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [securityAnswer1, setSecurityAnswer1] = useState("");
  const [securityAnswer2, setSecurityAnswer2] = useState("");
  const [securityAnswer3, setSecurityAnswer3] = useState("");
  const [securityPin, setSecurityPin] = useState("");

  // Terms acceptance checkbox
  const [termsAccepted, setTermsAccepted] = useState(false);

  const handleNextStep = () => {
    if (currentStep === 1) {
      // Validate Basic Info before proceeding
      if (!firstName.trim() || !lastName.trim() || !email.trim() || !phoneNumber.trim()) {
        toast({
          title: uiText("Missing Information"),
          description: uiText("Please fill in all required fields (name, email, phone number)"),
          variant: "destructive"
        });
        return;
      }
      goToStep(2);
    }
  };

  const handleSubmit = async () => {
    // Validate required fields
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !phoneNumber.trim()) {
      toast({
        title: uiText("Missing Information"),
        description: uiText("Please fill in all required fields (name, email, phone number)"),
        variant: "destructive"
      });
      return;
    }

    // Validate security setup fields
    if (!password || !confirmPassword || !securityAnswer1 || !securityAnswer2 || !securityAnswer3 || !securityPin) {
      toast({
        title: uiText("Missing Security Information"),
        description: uiText("Please complete all security setup fields (password, security questions, and PIN)"),
        variant: "destructive"
      });
      return;
    }

    // Validate password match
    if (password !== confirmPassword) {
      toast({
        title: uiText("Password Mismatch"),
        description: uiText("Passwords do not match"),
        variant: "destructive"
      });
      return;
    }

    // Validate password strength
    if (password.length < 10 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password) || !/[^a-zA-Z0-9]/.test(password)) {
      toast({
        title: uiText("Weak Password"),
        description: uiText("Password must be at least 10 characters with letters, numbers, and special characters"),
        variant: "destructive"
      });
      return;
    }

    // Validate PIN (4 digits)
    if (!/^\d{4}$/.test(securityPin)) {
      toast({
        title: uiText("Invalid PIN"),
        description: uiText("Security PIN must be exactly 4 digits"),
        variant: "destructive"
      });
      return;
    }

    // Validate terms acceptance
    if (!termsAccepted) {
      toast({
        title: uiText("Terms Not Accepted"),
        description: uiText("You must agree to the Terms of Use, Privacy Policy, Disclaimer, and Community Guidelines to create an account"),
        variant: "destructive"
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await apiRequest("POST", "/api/auth/signup", {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phoneNumber: phoneNumber.trim(),
        bio: bio.trim(),
        kliqName: kliqName.trim(),
        birthdate: birthdate || null,
        password: password.trim(),
        securityAnswer1: securityAnswer1.trim(),
        securityAnswer2: securityAnswer2.trim(),
        securityAnswer3: securityAnswer3.trim(),
        securityPin: securityPin.trim(),
        inviteCode: inviteCode || undefined
      });

      toast({
        title: uiText("Welcome to MyKliq!"),
        description: uiText("Your profile has been created successfully."),
      });

      // Redirect to the new user's profile page with newUser flag for onboarding modal
      window.location.href = "/profile?newUser=true";
    } catch (error: any) {
      toast({
        title: uiText("Signup Failed"),
        description: error.message || uiText("Failed to create your profile. Please try again."),
        variant: "destructive"
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background p-4" style={{ paddingTop: installBannerInset + 16 }}>
      <div className="w-full max-w-sm md:max-w-2xl lg:max-w-4xl xl:max-w-5xl mx-auto">
        {currentStep > 1 && (
          <Button
            type="button"
            variant="ghost"
            onClick={handlePreviousStep}
            disabled={isSubmitting}
            className="mb-4"
            data-testid="button-signup-back"
          >
            <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
            {uiText("Back")}
          </Button>
        )}
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold text-primary mb-2">{uiText("Welcome to MyKliq!")}</h1>
          <p className="text-muted-foreground">{uiText("Create your profile to join your exclusive social circle")}</p>
        </div>

        <Card className="bg-card border-border">
          <CardHeader>
            <CardTitle className="text-foreground flex items-center gap-2">
              <User className="w-5 h-5" />
              {uiText("Create Your Profile")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-6">
              {/* Progress indicator */}
              <div className="flex items-center justify-center space-x-4">
                <div className={`flex items-center justify-center w-8 h-8 rounded-full ${currentStep >= 1 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                  {uiText("1")}
                </div>
                <div className={`h-1 w-12 ${currentStep >= 2 ? 'bg-primary' : 'bg-muted'}`}></div>
                <div className={`flex items-center justify-center w-8 h-8 rounded-full ${currentStep >= 2 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                  {uiText("2")}
                </div>
              </div>

              <div className="text-center">
                <h3 className="text-lg font-semibold">
                  {currentStep === 1 && uiText("Basic Information")}
                  {currentStep === 2 && uiText("Security Setup")}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {currentStep === 1 && uiText("Tell us who you are")}
                  {currentStep === 2 && uiText("Secure your account")}
                </p>
              </div>

              {/* Step 1: Basic Info */}
              {currentStep === 1 && (
                <div className="space-y-4">
                {inviteCode && (
                  <div
                    className="rounded-lg border border-green-300 bg-green-50 px-3.5 py-2.5 text-sm font-semibold text-green-900 text-center"
                    data-testid="banner-invite-code-applied"
                  >
                    {uiText("VIP Invite Code {{code}} applied!", { code: inviteCode })}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-foreground flex items-center gap-2">
                      <User className="w-4 h-4" />
                      {uiText("First Name *")}
                    </Label>
                    <Input
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder={uiText("Your first name")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-first-name"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground flex items-center gap-2">
                      <User className="w-4 h-4" />
                      {uiText("Last Name *")}
                    </Label>
                    <Input
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder={uiText("Your last name")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-last-name"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground flex items-center gap-2">
                      <Mail className="w-4 h-4" />
                      {uiText("Email *")}
                    </Label>
                    <Input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={uiText("your.email@example.com")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-email"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground flex items-center gap-2">
                      <Phone className="w-4 h-4" />
                      {uiText("Phone Number *")}
                    </Label>
                    <Input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder={uiText("(555) 123-4567")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-phone"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label className="text-foreground flex items-center gap-2">
                      <Calendar className="w-4 h-4" />
                      {uiText("Birthday")}
                    </Label>
                    <Input
                      type="date"
                      value={birthdate}
                      onChange={(e) => setBirthdate(e.target.value)}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-birthdate"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label className="text-foreground">{uiText("Kliq Name")}</Label>
                    <Input
                      value={kliqName}
                      onChange={(e) => setKliqName(e.target.value)}
                      placeholder={uiText("My Kliq")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-kliq-name"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label className="text-foreground">{uiText("Bio")}</Label>
                    <Textarea
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder={uiText("Tell us about yourself...")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500 resize-none"
                      rows={3}
                      data-testid="input-bio"
                    />
                  </div>
                </div>
                </div>
              )}

              {/* Step 2: Security Setup */}
              {currentStep === 2 && (
                <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-foreground">{uiText("Password *")}</Label>
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={uiText("Enter secure password")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-password"
                    />
                    <p className="text-xs text-muted-foreground">
                      {uiText("At least 10 characters with letters, numbers, and special characters")}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground">{uiText("Confirm Password *")}</Label>
                    <Input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={uiText("Confirm your password")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-confirm-password"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label className="text-foreground">{uiText("Security Questions *")}</Label>
                    <p className="text-sm text-muted-foreground">{uiText("These will help you recover your account if needed")}</p>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground">{uiText("What was your first car? *")}</Label>
                    <Input
                      value={securityAnswer1}
                      onChange={(e) => setSecurityAnswer1(e.target.value)}
                      placeholder={uiText("Your answer")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-security-answer-1"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground">{uiText("What is your mother's maiden name? *")}</Label>
                    <Input
                      value={securityAnswer2}
                      onChange={(e) => setSecurityAnswer2(e.target.value)}
                      placeholder={uiText("Your answer")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-security-answer-2"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground">{uiText("What was your favorite teacher's last name? *")}</Label>
                    <Input
                      value={securityAnswer3}
                      onChange={(e) => setSecurityAnswer3(e.target.value)}
                      placeholder={uiText("Your answer")}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-security-answer-3"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground">{uiText("4-Digit Security PIN *")}</Label>
                    <Input
                      type="password"
                      value={securityPin}
                      onChange={(e) => setSecurityPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder={uiText("1234")}
                      maxLength={4}
                      className="bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                      data-testid="input-security-pin"
                    />
                    <p className="text-xs text-muted-foreground">
                      {uiText("For additional account verification")}
                    </p>
                  </div>
                </div>
                </div>
              )}

              {/* Policy acceptance completes signup on the security page. */}
              {currentStep === 2 && (
                <div className="space-y-4 pt-4 pb-2">
                  <div className="border border-border rounded-lg p-4 bg-muted/50">
                    <div className="flex items-start space-x-3">
                      <Checkbox
                        id="terms-checkbox"
                        checked={termsAccepted}
                        onCheckedChange={(checked) => setTermsAccepted(checked as boolean)}
                        className="mt-1"
                        data-testid="checkbox-terms-acceptance"
                      />
                      <div className="flex-1">
                        <label
                          htmlFor="terms-checkbox"
                          className="text-sm text-foreground leading-relaxed cursor-pointer"
                        >
                          {uiText("I agree to the")}{" "}
                          <Link 
                            href="/terms-of-use" 
                            className="text-primary hover:underline font-medium"
                            target="_blank"
                            data-testid="link-terms-of-use"
                          >
                            {uiText("Terms of Use")}
                          </Link>
                          {", "}
                          <Link 
                            href="/privacy-policy" 
                            className="text-primary hover:underline font-medium"
                            target="_blank"
                            data-testid="link-privacy-policy"
                          >
                            {uiText("Privacy Policy")}
                          </Link>
                          {", "}
                          <Link 
                            href="/disclaimer" 
                            className="text-primary hover:underline font-medium"
                            target="_blank"
                            data-testid="link-disclaimer"
                          >
                            {uiText("Disclaimer")}
                          </Link>
                          {uiText(", and ")}
                          <Link 
                            href="/community-guidelines" 
                            className="text-primary hover:underline font-medium"
                            target="_blank"
                            data-testid="link-community-guidelines"
                          >
                            {uiText("Community Guidelines")}
                          </Link>
                          {" *"}
                        </label>
                        <p className="text-xs text-muted-foreground mt-2">
                          {uiText("By creating an account, you acknowledge that you have read and agree to our policies")}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Navigation buttons */}
              <div className="flex justify-between pt-6">
                <Button
                  type="button"
                  onClick={handlePreviousStep}
                  disabled={currentStep === 1 || isSubmitting}
                  variant="outline"
                  className={currentStep === 1 ? "invisible" : ""}
                  data-testid="button-previous-step"
                >
                  {uiText("Previous")}
                </Button>
                
                <Button
                  type="button"
                  onClick={currentStep === 2 ? handleSubmit : handleNextStep}
                  disabled={isSubmitting}
                  className="px-8"
                  data-testid={currentStep === 2 ? "button-create-profile" : "button-next-step"}
                >
                  {isSubmitting 
                    ? uiText("Creating Profile...")
                    : currentStep === 2 
                      ? uiText("Create Profile")
                      : uiText("Next Step")
                  }
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
        <Footer />
      </div>
    </div>
  );
}