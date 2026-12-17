import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Trash2, Edit, Plus, Eye, MousePointer, Calendar, FileText, CheckCircle, XCircle, Clock, AlertCircle, Mail, Phone, Globe, Building2, DollarSign } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { SponsoredAd, AdvertiserApplication } from "@shared/schema";
import { getTextColorForBackground, isBlackBackground } from "@/lib/colorUtils";
import { PageWrapper } from "@/components/PageWrapper";
import { ForcedLightSurface } from "@/components/ForcedLightSurface";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatNativeDate } from "@/i18n/formatting";

// Ad Preview Component with dynamic text colors
interface AdPreviewProps {
  title: string;
  description: string;
  backgroundColor: string;
  ctaText: string;
  category: string;
}

function AdPreview({ title, description, backgroundColor, ctaText, category }: AdPreviewProps) {
  useUiLanguage();
  const textColor = getTextColorForBackground(backgroundColor);
  
  return (
    <Card 
      className="relative overflow-hidden border-l-4 border-l-blue-500"
      style={{ backgroundColor }}
      data-testid="ad-preview"
    >
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-3">
          <Badge variant="secondary" className="text-xs">
            {uiText("Sponsored")}
          </Badge>
          <Badge variant="outline" className="text-xs">
            {category}
          </Badge>
        </div>
        
        <div className="space-y-3">
          <h3 
            className="text-lg font-semibold leading-tight"
            style={{ color: textColor }}
            data-testid="preview-title"
          >
            {title}
          </h3>
          
          <p 
            className="text-sm leading-relaxed"
            style={{ color: textColor }}
            data-testid="preview-description"
          >
            {description}
          </p>
          
          <Button 
            size="sm" 
            className="mt-3"
            data-testid="preview-cta"
          >
            {ctaText}
          </Button>
        </div>
        
        <div className="text-xs mt-3 opacity-70" style={{ color: textColor }}>
          {uiText("Text color:")} {isBlackBackground(backgroundColor) ? uiText("White (black background)") : uiText("Black (colored background)")}
        </div>
      </CardContent>
    </Card>
  );
}

const adFormSchema = z.object({
  title: z.string().min(1, "Title is required").max(100, "Title too long"),
  description: z.string().min(1, "Description is required").max(500, "Description too long"),
  imageUrl: z.string().url("Must be a valid URL").optional().or(z.literal("")),
  videoUrl: z.string().url("Must be a valid URL").optional().or(z.literal("")),
  ctaText: z.string().min(1, "Call-to-action text is required").max(30, "CTA text too long"),
  ctaUrl: z.string().url("Must be a valid URL"),
  backgroundColor: z.string().default("#ffffff"),
  category: z.enum(["fitness", "tech", "food", "travel", "fashion", "entertainment", "education", "finance", "health", "lifestyle"]),
  targetInterests: z.array(z.string()).default([]),
  targetMusicGenres: z.array(z.string()).default([]),
  targetRelationshipStatus: z.array(z.string()).default([]),
  targetHobbies: z.array(z.string()).default([]),
  targetPetPreferences: z.array(z.string()).default([]),
  targetLifestyle: z.array(z.string()).default([]),
  targetAgeMin: z.number().min(13).max(100).optional(),
  targetAgeMax: z.number().min(13).max(100).optional(),
  priority: z.number().min(1).max(10).default(1),
  dailyBudget: z.number().min(0).optional(),
  costPerClick: z.number().min(0).optional(),
  startDate: z.string(),
  endDate: z.string(),
  advertiserName: z.string().min(1, "Advertiser name is required"),
  advertiserEmail: z.string().email("Must be a valid email"),
});

type AdFormData = z.infer<typeof adFormSchema>;

export default function AdsManager() {
  useUiLanguage();
  const { toast } = useToast();
  const [editingAd, setEditingAd] = useState<SponsoredAd | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showApplications, setShowApplications] = useState(false);
  const [selectedApplication, setSelectedApplication] = useState<AdvertiserApplication | null>(null);
  const [applicationFilter, setApplicationFilter] = useState<string>("all");

  // Fetch ads
  const { data: ads = [], isLoading } = useQuery<SponsoredAd[]>({
    queryKey: ['/api/ads'],
  });

  // Fetch advertiser applications
  const { data: applications = [], isLoading: applicationsLoading, error: applicationsError } = useQuery<AdvertiserApplication[]>({
    queryKey: ['/api/advertiser-applications', applicationFilter],
    queryFn: async () => {
      const url = applicationFilter && applicationFilter !== 'all' 
        ? `/api/advertiser-applications?status=${applicationFilter}`
        : '/api/advertiser-applications';
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to fetch applications');
      }
      return response.json();
    },
    enabled: showApplications,
  });

  // Count pending applications for badge
  const pendingCount = applications.filter(app => app.status === 'pending').length;

  // Form setup
  const form = useForm<AdFormData>({
    resolver: zodResolver(adFormSchema),
    defaultValues: {
      title: "",
      description: "",
      imageUrl: "",
      videoUrl: "",
      backgroundColor: "#ffffff",
      ctaText: "Learn More",
      ctaUrl: "",
      category: "lifestyle",
      targetInterests: [],
      targetMusicGenres: [],
      targetRelationshipStatus: [],
      targetHobbies: [],
      targetPetPreferences: [],
      targetLifestyle: [],
      priority: 1,
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      advertiserName: "",
      advertiserEmail: "",
    },
  });

  // Create ad mutation
  const createAdMutation = useMutation({
    mutationFn: async (data: AdFormData) => {
      const payload = {
        ...data,
        imageUrl: data.imageUrl || undefined,
        videoUrl: data.videoUrl || undefined,
        dailyBudget: data.dailyBudget || undefined,
        costPerClick: data.costPerClick || undefined,
        targetAgeMin: data.targetAgeMin || undefined,
        targetAgeMax: data.targetAgeMax || undefined,
        startDate: new Date(data.startDate).toISOString(),
        endDate: new Date(data.endDate).toISOString(),
        status: 'active' as const,
      };
      return apiRequest('/api/ads', 'POST', payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/ads'] });
      toast({ title: "Success", description: "Ad created successfully" });
      setShowForm(false);
      form.reset();
    },
    onError: (error: any) => {
      toast({ 
        title: "Error", 
        description: error.message || "Failed to create ad",
        variant: "destructive" 
      });
    },
  });

  // Update ad mutation
  const updateAdMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: AdFormData }) => {
      const payload = {
        ...data,
        imageUrl: data.imageUrl || undefined,
        videoUrl: data.videoUrl || undefined,
        dailyBudget: data.dailyBudget || undefined,
        costPerClick: data.costPerClick || undefined,
        targetAgeMin: data.targetAgeMin || undefined,
        targetAgeMax: data.targetAgeMax || undefined,
        startDate: new Date(data.startDate).toISOString(),
        endDate: new Date(data.endDate).toISOString(),
      };
      return apiRequest(`/api/ads/${id}`, 'PATCH', payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/ads'] });
      toast({ title: "Success", description: "Ad updated successfully" });
      setEditingAd(null);
      setShowForm(false);
      form.reset();
    },
    onError: (error: any) => {
      toast({ 
        title: "Error", 
        description: error.message || "Failed to update ad",
        variant: "destructive" 
      });
    },
  });

  // Delete ad mutation
  const deleteAdMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/ads/${id}`, 'DELETE');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/ads'] });
      toast({ title: "Success", description: "Ad deleted successfully" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Error", 
        description: error.message || "Failed to delete ad",
        variant: "destructive" 
      });
    },
  });

  // Toggle ad status mutation
  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'active' | 'paused' }) => {
      return apiRequest(`/api/ads/${id}/status`, 'PATCH', { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/ads'] });
      toast({ title: "Success", description: "Ad status updated" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Error", 
        description: error.message || "Failed to update ad status",
        variant: "destructive" 
      });
    },
  });

  // Update advertiser application status
  const updateApplicationMutation = useMutation({
    mutationFn: async ({ id, status, adminNotes }: { id: string; status: string; adminNotes?: string }) => {
      return apiRequest(`/api/advertiser-applications/${id}`, 'PATCH', { status, adminNotes });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/advertiser-applications'] });
      setSelectedApplication(null);
      toast({ title: "Success", description: "Application status updated" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Error", 
        description: error.message || "Failed to update application",
        variant: "destructive" 
      });
    },
  });

  const getStatusBadge = (status: string) => {
    const variants: Record<string, { variant: "default" | "secondary" | "destructive" | "outline"; icon: any; label: string }> = {
      pending: { variant: "secondary", icon: Clock, label: "Pending" },
      under_review: { variant: "outline", icon: Eye, label: "Under Review" },
      approved: { variant: "default", icon: CheckCircle, label: "Approved" },
      rejected: { variant: "destructive", icon: XCircle, label: "Rejected" },
      needs_info: { variant: "outline", icon: AlertCircle, label: "Needs Info" },
    };
    const config = variants[status] || variants.pending;
    const Icon = config.icon;
    return (
      <Badge variant={config.variant} className="flex items-center gap-1">
        <Icon className="w-3 h-3" />
        {uiText(config.label)}
      </Badge>
    );
  };

  const handleEdit = (ad: SponsoredAd) => {
    setEditingAd(ad);
    setShowForm(true);
    form.reset({
      title: ad.title,
      description: ad.description,
      imageUrl: ad.imageUrl ?? "",
      videoUrl: ad.videoUrl ?? "",
      backgroundColor: ad.backgroundColor ?? "#ffffff",
      ctaText: ad.ctaText ?? "Learn More",
      ctaUrl: ad.ctaUrl,
      category: ad.category as "fitness" | "tech" | "food" | "travel" | "fashion" | "entertainment" | "education" | "finance" | "health" | "lifestyle",
      targetInterests: ad.targetInterests || [],
      targetMusicGenres: ad.targetMusicGenres || [],
      targetRelationshipStatus: ad.targetRelationshipStatus || [],
      targetHobbies: ad.targetHobbies || [],
      targetPetPreferences: ad.targetPetPreferences || [],
      targetLifestyle: ad.targetLifestyle || [],
      targetAgeMin: ad.targetAgeMin ? Number(ad.targetAgeMin) : undefined,
      targetAgeMax: ad.targetAgeMax ? Number(ad.targetAgeMax) : undefined,
      priority: Number(ad.priority),
      dailyBudget: ad.dailyBudget ? Number(ad.dailyBudget) : undefined,
      costPerClick: ad.costPerClick ? Number(ad.costPerClick) : undefined,
      startDate: ad.startDate ? new Date(ad.startDate).toISOString().split('T')[0] : '',
      endDate: ad.endDate ? new Date(ad.endDate).toISOString().split('T')[0] : '',
      advertiserName: ad.advertiserName,
      advertiserEmail: ad.advertiserEmail,
    });
  };

  const onSubmit = (data: AdFormData) => {
    if (editingAd) {
      updateAdMutation.mutate({ id: editingAd.id, data });
    } else {
      createAdMutation.mutate(data);
    }
  };

  const handleNewAd = () => {
    setEditingAd(null);
    setShowForm(true);
    form.reset();
  };

  if (isLoading) {
    return (
      <PageWrapper className="!bg-white">
        <ForcedLightSurface className="p-6">{uiText("Loading ads...")}</ForcedLightSurface>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper className="!bg-white">
      <ForcedLightSurface>
      <div className="w-full max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px] mx-auto p-4 md:p-6 space-y-4 md:space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">{uiText("Sponsored Ads Manager")}</h1>
            <p className="text-gray-600">{uiText("Manage your sponsored advertisements")}</p>
          </div>
        <div className="flex items-center gap-2">
          <Button 
            variant={showApplications ? "default" : "outline"}
            onClick={() => setShowApplications(!showApplications)} 
            data-testid="pending-applications-button"
            className="relative"
          >
            <FileText className="w-4 h-4 mr-2" />
            {uiText("Pending Applications")}
            {pendingCount > 0 && (
              <Badge variant="destructive" className="ml-2 h-5 w-5 p-0 flex items-center justify-center text-xs">
                {pendingCount}
              </Badge>
            )}
          </Button>
          <Button onClick={handleNewAd} data-testid="new-ad-button">
            <Plus className="w-4 h-4 mr-2" />
            {uiText("New Ad")}
          </Button>
        </div>
      </div>

      {/* Advertiser Applications Section */}
      {showApplications && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="w-5 h-5" />
                  {uiText("Advertiser Applications")}
                </CardTitle>
                <CardDescription>{uiText("Review and manage advertiser onboarding applications")}</CardDescription>
              </div>
              <Select value={applicationFilter} onValueChange={setApplicationFilter}>
                <SelectTrigger className="w-40" data-testid="application-filter">
                  <SelectValue placeholder={uiText("Filter by status")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{uiText("All Applications")}</SelectItem>
                  <SelectItem value="pending">{uiText("Pending")}</SelectItem>
                  <SelectItem value="under_review">{uiText("Under Review")}</SelectItem>
                  <SelectItem value="approved">{uiText("Approved")}</SelectItem>
                  <SelectItem value="rejected">{uiText("Rejected")}</SelectItem>
                  <SelectItem value="needs_info">{uiText("Needs Info")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            {applicationsLoading ? (
              <div className="text-center py-8 text-gray-500">{uiText("Loading applications...")}</div>
            ) : applicationsError ? (
              <div className="text-center py-8 text-red-500">
                {(applicationsError as Error).message || uiText("Failed to load applications. You may need admin privileges.")}
              </div>
            ) : applications.length === 0 ? (
              <div className="text-center py-8 text-gray-500">{uiText("No applications found")}</div>
            ) : (
              <div className="space-y-4">
                {applications.map((app) => (
                  <Card key={app.id} className="border-l-4 border-l-purple-500" data-testid={`application-card-${app.id}`}>
                    <CardContent className="p-4">
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold text-lg">{app.businessName}</h3>
                            {getStatusBadge(app.status)}
                          </div>
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-gray-600">
                            <div className="flex items-center gap-1">
                              <Building2 className="w-4 h-4" />
                              <span>{app.contactPerson}</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <Mail className="w-4 h-4" />
                              <a href={`mailto:${app.email}`} className="text-blue-600 hover:underline">{app.email}</a>
                            </div>
                            <div className="flex items-center gap-1">
                              <Phone className="w-4 h-4" />
                              <span>{app.phone}</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <Globe className="w-4 h-4" />
                              <a href={app.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline truncate max-w-[200px]">
                                {app.website}
                              </a>
                            </div>
                          </div>

                          {(app.proposedDailyBudget || app.proposedCostPerClick) && (
                            <div className="flex items-center gap-4 text-sm">
                              {app.proposedDailyBudget && (
                                <div className="flex items-center gap-1">
                                  <DollarSign className="w-4 h-4 text-green-600" />
                                  <span>{uiText("Daily: ${{proposedDailyBudget}}", { "proposedDailyBudget": app.proposedDailyBudget })}</span>
                                </div>
                              )}
                              {app.proposedCostPerClick && (
                                <div className="flex items-center gap-1">
                                  <MousePointer className="w-4 h-4 text-blue-600" />
                                  <span>{uiText("CPC: ${{proposedCostPerClick}}", { "proposedCostPerClick": app.proposedCostPerClick })}</span>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="text-xs text-muted-foreground">
                            {uiText("Submitted: {{date}}", { date: formatNativeDate(app.submittedAt || 0) })}
                          </div>
                        </div>

                        <div className="flex flex-col gap-2">
                          <Button 
                            size="sm" 
                            variant="outline"
                            onClick={() => setSelectedApplication(app)}
                            data-testid={`view-application-${app.id}`}
                          >
                            <Eye className="w-4 h-4 mr-1" />
                            {uiText("View Details")}
                          </Button>
                          {app.status === 'pending' && (
                            <>
                              <Button 
                                size="sm" 
                                variant="default"
                                onClick={() => updateApplicationMutation.mutate({ id: app.id, status: 'approved' })}
                                disabled={updateApplicationMutation.isPending}
                                data-testid={`approve-application-${app.id}`}
                              >
                                <CheckCircle className="w-4 h-4 mr-1" />
                                {uiText("Approve")}
                              </Button>
                              <Button 
                                size="sm" 
                                variant="destructive"
                                onClick={() => updateApplicationMutation.mutate({ id: app.id, status: 'rejected' })}
                                disabled={updateApplicationMutation.isPending}
                                data-testid={`reject-application-${app.id}`}
                              >
                                <XCircle className="w-4 h-4 mr-1" />
                                {uiText("Reject")}
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Application Detail Dialog */}
      <Dialog open={!!selectedApplication} onOpenChange={() => setSelectedApplication(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {selectedApplication && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {selectedApplication.businessName}
                  {getStatusBadge(selectedApplication.status || 'pending')}
                </DialogTitle>
                <DialogDescription>
                  {uiText("Application ID: {{id}} | Submitted: {{date}}", {
                    id: selectedApplication.id,
                    date: formatNativeDate(selectedApplication.submittedAt || 0),
                  })}
                </DialogDescription>
              </DialogHeader>
              
              <div className="space-y-4">
                <div>
                  <h4 className="font-semibold mb-2">{uiText("Business Information")}</h4>
                  <div className="grid grid-cols-2 gap-2 text-sm bg-gray-50 dark:bg-gray-800 p-3 rounded">
                    <div><strong>{uiText("Contact:")}</strong> {selectedApplication.contactPerson}</div>
                    <div><strong>{uiText("Email:")}</strong> {selectedApplication.email}</div>
                    <div><strong>{uiText("Phone:")}</strong> {selectedApplication.phone}</div>
                    <div><strong>{uiText("Website:")}</strong> <a href={selectedApplication.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">{selectedApplication.website}</a></div>
                    {selectedApplication.taxId && <div><strong>{uiText("Tax ID:")}</strong> {selectedApplication.taxId}</div>}
                    {selectedApplication.businessAddress && <div className="col-span-2"><strong>{uiText("Address:")}</strong> {selectedApplication.businessAddress}</div>}
                  </div>
                </div>

                {selectedApplication.adCreatives && (
                  <div>
                    <h4 className="font-semibold mb-2">{uiText("Ad Creative Details")}</h4>
                    <div className="text-sm bg-gray-50 dark:bg-gray-800 p-3 rounded">
                      <pre className="whitespace-pre-wrap">{JSON.stringify(selectedApplication.adCreatives, null, 2)}</pre>
                    </div>
                  </div>
                )}

                {selectedApplication.targetingPrefs && (
                  <div>
                    <h4 className="font-semibold mb-2">{uiText("Targeting Preferences")}</h4>
                    <div className="text-sm bg-gray-50 dark:bg-gray-800 p-3 rounded">
                      <pre className="whitespace-pre-wrap">{String(JSON.stringify(selectedApplication.targetingPrefs, null, 2))}</pre>
                    </div>
                  </div>
                )}

                <div>
                  <h4 className="font-semibold mb-2">{uiText("Budget & Timeline")}</h4>
                  <div className="grid grid-cols-2 gap-2 text-sm bg-gray-50 dark:bg-gray-800 p-3 rounded">
                    <div><strong>{uiText("Daily Budget:")}</strong> ${selectedApplication.proposedDailyBudget || uiText("Not specified")}</div>
                    <div><strong>{uiText("CPC:")}</strong> ${selectedApplication.proposedCostPerClick || uiText("Not specified")}</div>
                    <div><strong>{uiText("Start Date:")}</strong> {selectedApplication.campaignStartDate || uiText("Not specified")}</div>
                    <div><strong>{uiText("End Date:")}</strong> {selectedApplication.campaignEndDate || uiText("Not specified")}</div>
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold mb-2">{uiText("Legal Compliance")}</h4>
                  <div className="text-sm bg-gray-50 dark:bg-gray-800 p-3 rounded space-y-1">
                    <div className="flex items-center gap-2">
                      {selectedApplication.termsAccepted ? <CheckCircle className="w-4 h-4 text-green-600" /> : <XCircle className="w-4 h-4 text-red-600" />}
                      {uiText("Terms & Conditions Accepted")}
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedApplication.privacyPolicyAccepted ? <CheckCircle className="w-4 h-4 text-green-600" /> : <XCircle className="w-4 h-4 text-red-600" />}
                      {uiText("Privacy Policy Accepted")}
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedApplication.businessLicenseVerified ? <CheckCircle className="w-4 h-4 text-green-600" /> : <XCircle className="w-4 h-4 text-red-600" />}
                      {uiText("Business License Verified")}
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="flex gap-2">
                {selectedApplication.status === 'pending' && (
                  <>
                    <Button 
                      variant="outline"
                      onClick={() => updateApplicationMutation.mutate({ id: selectedApplication.id, status: 'under_review' })}
                      disabled={updateApplicationMutation.isPending}
                    >
                      <Eye className="w-4 h-4 mr-1" />
                      {uiText("Mark Under Review")}
                    </Button>
                    <Button 
                      variant="outline"
                      onClick={() => updateApplicationMutation.mutate({ id: selectedApplication.id, status: 'needs_info' })}
                      disabled={updateApplicationMutation.isPending}
                    >
                      <AlertCircle className="w-4 h-4 mr-1" />
                      {uiText("Request Info")}
                    </Button>
                    <Button 
                      variant="default"
                      onClick={() => updateApplicationMutation.mutate({ id: selectedApplication.id, status: 'approved' })}
                      disabled={updateApplicationMutation.isPending}
                    >
                      <CheckCircle className="w-4 h-4 mr-1" />
                      {uiText("Approve")}
                    </Button>
                    <Button 
                      variant="destructive"
                      onClick={() => updateApplicationMutation.mutate({ id: selectedApplication.id, status: 'rejected' })}
                      disabled={updateApplicationMutation.isPending}
                    >
                      <XCircle className="w-4 h-4 mr-1" />
                      {uiText("Reject")}
                    </Button>
                  </>
                )}
                {selectedApplication.status !== 'pending' && (
                  <Button variant="outline" onClick={() => setSelectedApplication(null)}>
                    {uiText("Close")}
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>{editingAd ? uiText("Edit Ad") : uiText("Create New Ad")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                <Tabs defaultValue="basic" className="w-full">
                  <TabsList>
                    <TabsTrigger value="basic">{uiText("Basic Info")}</TabsTrigger>
                    <TabsTrigger value="targeting">{uiText("Targeting")}</TabsTrigger>
                    <TabsTrigger value="budget">{uiText("Budget & Dates")}</TabsTrigger>
                  </TabsList>

                  <TabsContent value="basic" className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="title"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Title")}</FormLabel>
                            <FormControl>
                              <Input {...field} data-testid="ad-title-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="category"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Category")}</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger data-testid="ad-category-select">
                                  <SelectValue placeholder={uiText("Select category")} />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="fitness">{uiText("Fitness")}</SelectItem>
                                <SelectItem value="tech">{uiText("Technology")}</SelectItem>
                                <SelectItem value="food">{uiText("Food & Drink")}</SelectItem>
                                <SelectItem value="travel">{uiText("Travel")}</SelectItem>
                                <SelectItem value="fashion">{uiText("Fashion")}</SelectItem>
                                <SelectItem value="entertainment">{uiText("Entertainment")}</SelectItem>
                                <SelectItem value="education">{uiText("Education")}</SelectItem>
                                <SelectItem value="finance">{uiText("Finance")}</SelectItem>
                                <SelectItem value="health">{uiText("Health")}</SelectItem>
                                <SelectItem value="lifestyle">{uiText("Lifestyle")}</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{uiText("Description")}</FormLabel>
                          <FormControl>
                            <Textarea {...field} rows={3} data-testid="ad-description-input" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="imageUrl"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Image URL (optional)")}</FormLabel>
                            <FormControl>
                              <Input {...field} placeholder={uiText("https://...")} data-testid="ad-image-url-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="videoUrl"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Video URL (optional)")}</FormLabel>
                            <FormControl>
                              <Input {...field} placeholder={uiText("https://...")} data-testid="ad-video-url-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="backgroundColor"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{uiText("Background Color")}</FormLabel>
                          <FormControl>
                            <Input {...field} type="color" data-testid="ad-background-color-input" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="ctaText"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Call-to-Action Text")}</FormLabel>
                            <FormControl>
                              <Input {...field} data-testid="ad-cta-text-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="ctaUrl"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Call-to-Action URL")}</FormLabel>
                            <FormControl>
                              <Input {...field} placeholder={uiText("https://...")} data-testid="ad-cta-url-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="advertiserName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Advertiser Name")}</FormLabel>
                            <FormControl>
                              <Input {...field} data-testid="ad-advertiser-name-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="advertiserEmail"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Advertiser Email")}</FormLabel>
                            <FormControl>
                              <Input {...field} type="email" data-testid="ad-advertiser-email-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </TabsContent>

                  <TabsContent value="targeting" className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="targetAgeMin"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Minimum Age (optional)")}</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                type="number" 
                                min="13" 
                                max="100"
                                onChange={(e) => field.onChange(e.target.value ? parseInt(e.target.value) : undefined)}
                                data-testid="ad-age-min-input"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="targetAgeMax"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Maximum Age (optional)")}</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                type="number" 
                                min="13" 
                                max="100"
                                onChange={(e) => field.onChange(e.target.value ? parseInt(e.target.value) : undefined)}
                                data-testid="ad-age-max-input"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="targetInterests"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{uiText("Target Interests (comma-separated)")}</FormLabel>
                          <FormControl>
                            <Input 
                              value={field.value.join(', ')}
                              onChange={(e) => field.onChange(e.target.value.split(',').map(s => s.trim()).filter(Boolean))}
                              placeholder={uiText("fitness, health, sports")}
                              data-testid="ad-interests-input"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </TabsContent>

                  <TabsContent value="budget" className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <FormField
                        control={form.control}
                        name="priority"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Priority (1-10)")}</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                type="number" 
                                min="1" 
                                max="10"
                                onChange={(e) => field.onChange(parseInt(e.target.value))}
                                data-testid="ad-priority-input"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="dailyBudget"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Daily Budget (optional)")}</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                type="number" 
                                min="0" 
                                step="0.01"
                                onChange={(e) => field.onChange(e.target.value ? parseFloat(e.target.value) : undefined)}
                                data-testid="ad-budget-input"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="costPerClick"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Cost per Click (optional)")}</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                type="number" 
                                min="0" 
                                step="0.01"
                                onChange={(e) => field.onChange(e.target.value ? parseFloat(e.target.value) : undefined)}
                                data-testid="ad-cpc-input"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="startDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("Start Date")}</FormLabel>
                            <FormControl>
                              <Input {...field} type="date" data-testid="ad-start-date-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="endDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{uiText("End Date")}</FormLabel>
                            <FormControl>
                              <Input {...field} type="date" data-testid="ad-end-date-input" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </TabsContent>
                </Tabs>

                {/* Real-time Ad Preview */}
                <div className="mt-6">
                  <h3 className="text-lg font-semibold mb-3">{uiText("Preview")}</h3>
                  <AdPreview 
                    title={form.watch("title") || uiText("Ad Title")}
                    description={form.watch("description") || uiText("Ad description will appear here")}
                    backgroundColor={form.watch("backgroundColor") || "#ffffff"}
                    ctaText={form.watch("ctaText") || "Learn More"}
                    category={form.watch("category")}
                  />
                </div>

                <div className="flex gap-2">
                  <Button 
                    type="submit" 
                    disabled={createAdMutation.isPending || updateAdMutation.isPending}
                    data-testid="save-ad-button"
                  >
                    {editingAd ? uiText("Update Ad") : uiText("Create Ad")}
                  </Button>
                  <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => {
                      setShowForm(false);
                      setEditingAd(null);
                      form.reset();
                    }}
                    data-testid="cancel-ad-button"
                  >
                    {uiText("Cancel")}
                  </Button>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4">
        <h2 className="text-xl font-semibold text-black dark:text-white">{uiText("Active Ads ({{length}})", { "length": ads.length })}</h2>
        {ads.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-center">
              <p className="text-gray-500 dark:text-gray-400">{uiText("No ads created yet")}</p>
            </CardContent>
          </Card>
        ) : (
          ads.map((ad) => {
            const backgroundColor = ad.backgroundColor || "#ffffff";
            const textColor = getTextColorForBackground(backgroundColor);
            
            return (
            <Card 
              key={ad.id} 
              data-testid={`ad-card-${ad.id}`}
              className="border-l-4 border-l-blue-500"
              style={{ backgroundColor }}
            >
              <CardContent className="p-6">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <h3 
                        className="text-lg font-semibold" 
                        style={{ color: textColor }}
                      >
                        {ad.title}
                      </h3>
                      <Badge 
                        variant={ad.status === 'active' ? "default" : "secondary"}
                        style={{ color: textColor, borderColor: textColor }}
                      >
                        {ad.status}
                      </Badge>
                      <Badge 
                        variant="outline" 
                        style={{ color: textColor, borderColor: textColor }}
                      >
                        {ad.category}
                      </Badge>
                    </div>
                    
                    <p 
                      className="text-sm mb-3" 
                      style={{ color: textColor }}
                    >
                      {ad.description}
                    </p>
                    
                    <div 
                      className="flex items-center gap-4 text-sm" 
                      style={{ color: textColor }}
                    >
                      <div className="flex items-center gap-1">
                        <Eye className="w-4 h-4" />
                        <span>{ad.impressions || 0} {uiText("views")}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <MousePointer className="w-4 h-4" />
                        <span>{ad.clicks || 0} {uiText("clicks")}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Calendar className="w-4 h-4" />
                        <span>{ad.startDate ? formatNativeDate(ad.startDate) : uiText("N/A")} - {ad.endDate ? formatNativeDate(ad.endDate) : uiText("N/A")}</span>
                      </div>
                    </div>

                    <div className="mt-2">
                      <span 
                        className="text-sm" 
                        style={{ color: textColor }}
                      >
                        {uiText("Advertiser: {{advertiserName}} ({{advertiserEmail}})", { "advertiserName": ad.advertiserName, "advertiserEmail": ad.advertiserEmail })}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Switch
                      checked={ad.status === 'active'}
                      onCheckedChange={(checked) => 
                        toggleStatusMutation.mutate({ 
                          id: ad.id, 
                          status: checked ? 'active' : 'paused' 
                        })
                      }
                      data-testid={`ad-status-toggle-${ad.id}`}
                    />
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => handleEdit(ad)}
                      data-testid={`edit-ad-${ad.id}`}
                    >
                      <Edit className="w-4 h-4" />
                    </Button>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => deleteAdMutation.mutate(ad.id)}
                      disabled={deleteAdMutation.isPending}
                      data-testid={`delete-ad-${ad.id}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
            );
          })
        )}
      </div>

      </div>
      </ForcedLightSurface>
    </PageWrapper>
  );
}