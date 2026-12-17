import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus, Trash2, Edit, Bell, User, CalendarDays, Users, Copy } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isSameDay, addMonths, subMonths, startOfWeek, endOfWeek, isToday, addDays } from "date-fns";
import { useLocation } from "wouter";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatDisplayDate } from "@/i18n/formatting";

type CalendarNote = {
  id: string;
  kliqId: string;
  userId: string;
  noteDate: string;
  title: string;
  description: string | null;
  remindKliq: boolean;
  reminderSent: boolean;
  createdAt: string;
  updatedAt: string;
  author: {
    id: string;
    firstName: string;
    lastName: string;
    profileImageUrl: string | null;
  };
};

type Event = {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  eventDate: string;
  author: {
    id: string;
    firstName: string;
    lastName: string;
    profileImageUrl: string | null;
  };
};

type AccessibleKliq = {
  kliqId: string;
  kliqName: string;
  kliqOwner: {
    id: string;
    firstName: string;
    lastName: string;
  };
  isOwner: boolean;
};

const noteFormSchema = z.object({
  title: z.string().min(1, "Title is required").max(255),
  description: z.string().optional(),
  noteDate: z.string().min(1, "Date is required"),
  remindKliq: z.boolean().default(false),
});

type NoteFormData = z.infer<typeof noteFormSchema>;

export default function Calendar() {
  useUiLanguage();
  const { toast } = useToast();
  const [location, setLocation] = useLocation();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<"month" | "week">("month");
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [editingNote, setEditingNote] = useState<CalendarNote | null>(null);
  const [noteToDelete, setNoteToDelete] = useState<CalendarNote | null>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [selectedKliqId, setSelectedKliqId] = useState<string | null>(null);
  const [isSyncConfirmOpen, setIsSyncConfirmOpen] = useState(false);

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const weekStart = startOfWeek(currentDate);
  const weekEnd = endOfWeek(currentDate);

  const calendarDays = viewMode === "month"
    ? eachDayOfInterval({ start: startOfWeek(monthStart), end: endOfWeek(monthEnd) })
    : eachDayOfInterval({ start: weekStart, end: weekEnd });

  // Fetch accessible kliqs
  const { data: accessibleKliqs = [], isLoading: kliqsLoading } = useQuery<AccessibleKliq[]>({
    queryKey: ['/api/calendar/accessible-kliqs'],
  });

  // Set default selected kliq when data loads
  useEffect(() => {
    if (accessibleKliqs.length > 0 && !selectedKliqId) {
      // Parse kliqId from URL or use first kliq (user's own kliq - they're always the owner of their own)
      const params = new URLSearchParams(window.location.search);
      const urlKliqId = params.get('kliqId');
      const defaultKliq = urlKliqId && accessibleKliqs.find(k => k.kliqId === urlKliqId)
        ? urlKliqId
        : accessibleKliqs.find(k => k.isOwner)?.kliqId || accessibleKliqs[0].kliqId;
      setSelectedKliqId(defaultKliq);
    }
  }, [accessibleKliqs, selectedKliqId]);

  // Fetch calendar notes for the current view
  const { data: notes = [], isLoading: notesLoading } = useQuery<CalendarNote[]>({
    queryKey: ['/api/calendar/notes', selectedKliqId, viewMode === "month" ? format(monthStart, 'yyyy-MM-dd') : format(weekStart, 'yyyy-MM-dd')],
    queryFn: async () => {
      if (!selectedKliqId) return [];
      const startDate = viewMode === "month" ? format(monthStart, 'yyyy-MM-dd') : format(weekStart, 'yyyy-MM-dd');
      const endDate = viewMode === "month" ? format(monthEnd, 'yyyy-MM-dd') : format(weekEnd, 'yyyy-MM-dd');
      return await apiRequest("GET", `/api/calendar/notes?kliqId=${selectedKliqId}&startDate=${startDate}&endDate=${endDate}`);
    },
    enabled: !!selectedKliqId,
  });

  // Fetch events
  const { data: events = [] } = useQuery<Event[]>({
    queryKey: ['/api/events'],
  });

  // Get current user
  const { data: user } = useQuery<any>({
    queryKey: ['/api/auth/user'],
  });

  const form = useForm<NoteFormData>({
    resolver: zodResolver(noteFormSchema),
    defaultValues: {
      title: "",
      description: "",
      noteDate: selectedDate ? format(selectedDate, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
      remindKliq: false,
    },
  });

  useEffect(() => {
    if (selectedDate) {
      form.setValue('noteDate', format(selectedDate, 'yyyy-MM-dd'));
    }
  }, [selectedDate, form]);

  useEffect(() => {
    if (editingNote) {
      form.reset({
        title: editingNote.title,
        description: editingNote.description || "",
        noteDate: editingNote.noteDate,
        remindKliq: editingNote.remindKliq,
      });
    }
  }, [editingNote, form]);

  const createNoteMutation = useMutation({
    mutationFn: async (data: NoteFormData) => {
      if (!selectedKliqId) throw new Error("No kliq selected");
      return await apiRequest("POST", "/api/calendar/notes", { ...data, kliqId: selectedKliqId });
    },
    onSuccess: async () => {
      // Clear enterprise cache first to prevent stale data
      try {
        const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
        await enhancedCache.removeByPattern('/api/calendar');
        await enhancedCache.removeByPattern('/api/events');
      } catch (e) {
        console.log('Cache clear error (non-critical):', e);
      }
      // Force refetch all calendar notes queries to ensure UI updates immediately
      await queryClient.refetchQueries({ 
        queryKey: ['/api/calendar/notes'],
        type: 'active'
      });
      await queryClient.refetchQueries({ 
        queryKey: ['/api/events'],
        type: 'active'
      });
      toast({ title: uiText("Note created successfully!") });
      setIsAddDialogOpen(false);
      setIsSheetOpen(false);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: uiText("Failed to create note"),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const updateNoteMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<NoteFormData> }) => {
      return await apiRequest("PUT", `/api/calendar/notes/${id}`, data);
    },
    onSuccess: async () => {
      // Clear enterprise cache first to prevent stale data
      try {
        const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
        await enhancedCache.removeByPattern('/api/calendar');
        await enhancedCache.removeByPattern('/api/events');
      } catch (e) {
        console.log('Cache clear error (non-critical):', e);
      }
      // Force refetch all calendar notes queries to ensure UI updates immediately
      await queryClient.refetchQueries({ 
        queryKey: ['/api/calendar/notes'],
        type: 'active'
      });
      toast({ title: uiText("Note updated successfully!") });
      setEditingNote(null);
      setIsAddDialogOpen(false);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: uiText("Failed to update note"),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest("DELETE", `/api/calendar/notes/${id}`, null);
    },
    onSuccess: async () => {
      setNoteToDelete(null);
      // Clear enterprise cache first to prevent stale data
      try {
        const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
        await enhancedCache.removeByPattern('/api/calendar');
        await enhancedCache.removeByPattern('/api/events');
      } catch (e) {
        console.log('Cache clear error (non-critical):', e);
      }
      // Force refetch all calendar notes queries to ensure UI updates immediately
      await queryClient.refetchQueries({ 
        queryKey: ['/api/calendar/notes'],
        type: 'active'
      });
      toast({ title: uiText("Note deleted successfully!") });
    },
    onError: (error: any) => {
      toast({
        title: uiText("Failed to delete note"),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const syncToAllMutation = useMutation({
    mutationFn: async () => {
      if (!selectedKliqId) throw new Error("No kliq selected");
      return await apiRequest("POST", "/api/calendar/sync-to-all", { sourceKliqId: selectedKliqId });
    },
    onSuccess: (data: any) => {
      setIsSyncConfirmOpen(false);
      if (data.targetKliqs === 0) {
        toast({ title: uiText("Nothing to sync"), description: uiText("You don't belong to any other kliqs.") });
      } else if (data.synced === 0) {
        toast({ title: uiText("Already up to date"), description: uiText("All your entries already exist across your {{count}} other kliqs.", { count: data.targetKliqs }) });
      } else {
        const summary = data.synced === 1
          ? uiText("Added {{count}} entry across {{kliqs}} kliqs.", { count: data.synced, kliqs: data.targetKliqs })
          : uiText("Added {{count}} entries across {{kliqs}} kliqs.", { count: data.synced, kliqs: data.targetKliqs });
        const skipped = data.skipped > 0
          ? ` ${uiText("{{count}} already existed and were skipped.", { count: data.skipped })}`
          : "";
        toast({ title: uiText("Sync complete"), description: `${summary}${skipped}` });
      }
    },
    onError: () => {
      setIsSyncConfirmOpen(false);
        toast({ title: uiText("Sync failed"), description: uiText("Failed to sync your calendar. Please try again."), variant: "destructive" });
    },
  });

  const onSubmit = (data: NoteFormData) => {
    if (editingNote) {
      updateNoteMutation.mutate({ id: editingNote.id, data });
    } else {
      createNoteMutation.mutate(data);
    }
  };

  const handlePreviousMonth = () => {
    setCurrentDate(viewMode === "month" ? subMonths(currentDate, 1) : new Date(currentDate.setDate(currentDate.getDate() - 7)));
  };

  const handleNextMonth = () => {
    setCurrentDate(viewMode === "month" ? addMonths(currentDate, 1) : new Date(currentDate.setDate(currentDate.getDate() + 7)));
  };

  const getNotesForDate = (date: Date) => {
    const dateStr = format(date, 'yyyy-MM-dd');
    return notes.filter(note => note.noteDate === dateStr);
  };

  const getEventsForDate = (date: Date) => {
    const dateStr = format(date, 'yyyy-MM-dd');
    return events.filter(event => {
      const eventDate = new Date(event.eventDate);
      return format(eventDate, 'yyyy-MM-dd') === dateStr;
    });
  };

  const handleDayClick = (date: Date) => {
    setSelectedDate(date);
    setIsSheetOpen(true);
  };

  const handleKliqChange = (kliqId: string) => {
    setSelectedKliqId(kliqId);
    // Update URL to persist selection
    const params = new URLSearchParams(window.location.search);
    params.set('kliqId', kliqId);
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
  };

  const handleAddNote = () => {
    setEditingNote(null);
    form.reset({
      title: "",
      description: "",
      noteDate: selectedDate ? format(selectedDate, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
      remindKliq: false,
    });
    setIsAddDialogOpen(true);
  };

  const selectedKliq = accessibleKliqs.find(k => k.kliqId === selectedKliqId);

  return (
    <div className="min-h-screen bg-background">
      <AlertDialog open={!!noteToDelete} onOpenChange={open => {
        if (!open && !deleteNoteMutation.isPending) setNoteToDelete(null);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{uiText("Delete calendar note?")}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {uiText('Are you sure you want to delete "{{title}}"? This cannot be undone.', { title: noteToDelete?.title ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteNoteMutation.isPending} data-testid="button-cancel-delete-note">
              {uiText("Cancel")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={deleteNoteMutation.isPending || !noteToDelete}
              onClick={() => {
                if (noteToDelete && !deleteNoteMutation.isPending) deleteNoteMutation.mutate(noteToDelete.id);
              }}
              data-testid="button-confirm-delete-note"
            >
              {deleteNoteMutation.isPending ? uiText("Deleting...") : uiText("Delete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Header */}
      <div className="bg-card border-b sticky top-0 z-10">
        <div className="w-full max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px] mx-auto px-4 py-4">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-bold flex items-center gap-2">
                <CalendarIcon className="h-6 w-6" />
                {uiText("Kliq Calendar")}
              </h1>
            </div>

            {/* Kliq Selector */}
            {accessibleKliqs.length > 0 && (
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-muted-foreground" />
                <Select value={selectedKliqId || undefined} onValueChange={handleKliqChange}>
                  <SelectTrigger className="w-64" data-testid="select-kliq">
                    <SelectValue placeholder={uiText("Select a kliq")} />
                  </SelectTrigger>
                  <SelectContent>
                    {accessibleKliqs.map((kliq) => (
                      <SelectItem key={kliq.kliqId} value={kliq.kliqId}>
                        {kliq.isOwner
                          ? `${kliq.kliqName} (${uiText("My Kliq")})`
                          : `${kliq.kliqName} (${uiText("{{name}}'s Kliq", { name: kliq.kliqOwner.firstName })})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {/* Sync to all kliqs button */}
                {accessibleKliqs.length > 1 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsSyncConfirmOpen(true)}
                    disabled={!selectedKliqId || syncToAllMutation.isPending}
                    data-testid="button-sync-calendar"
                    className="flex items-center gap-1.5"
                  >
                    <Copy className={`h-4 w-4 ${syncToAllMutation.isPending ? 'animate-pulse' : ''}`} />
                    {syncToAllMutation.isPending ? uiText("Syncing…") : uiText("Sync")}
                  </Button>
                )}
              </div>
            )}

            {/* Sync confirmation dialog */}
            <Dialog open={isSyncConfirmOpen} onOpenChange={setIsSyncConfirmOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>{uiText("Sync to all kliqs?")}</DialogTitle>
                </DialogHeader>
                <p className="text-sm text-muted-foreground">
                  {uiText("This will copy all your calendar entries from {{name}} to your other {{count}} kliqs. Entries that already exist in other kliqs won't be duplicated.", {
                    name: accessibleKliqs.find(k => k.kliqId === selectedKliqId)?.kliqName || "this kliq",
                    count: accessibleKliqs.length - 1,
                  })}
                </p>
                <div className="flex justify-end gap-2 mt-2">
                  <Button variant="outline" onClick={() => setIsSyncConfirmOpen(false)} disabled={syncToAllMutation.isPending}>
                    {uiText("Cancel")}
                  </Button>
                  <Button onClick={() => syncToAllMutation.mutate()} disabled={syncToAllMutation.isPending}>
                    <Copy className="h-4 w-4 mr-1.5" />
                    {syncToAllMutation.isPending ? uiText("Syncing…") : uiText("Sync")}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          <div className="flex items-center justify-between mt-4">
            <div></div>
            <div className="flex gap-2">
              <Button
                variant={viewMode === "month" ? "default" : "outline"}
                size="sm"
                onClick={() => setViewMode("month")}
                data-testid="button-month-view"
              >
                {uiText("Month")}
              </Button>
              <Button
                variant={viewMode === "week" ? "default" : "outline"}
                size="sm"
                onClick={() => setViewMode("week")}
                data-testid="button-week-view"
              >
                {uiText("Week")}
              </Button>
            </div>
          </div>

          {/* Navigation */}
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon" onClick={handlePreviousMonth} data-testid="button-prev">
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <h2 className="text-xl font-semibold" data-testid="text-current-month">
              {formatDisplayDate(currentDate, viewMode === "month" ? "MMMM yyyy" : "MMM dd, yyyy")}
            </h2>
            <Button variant="ghost" size="icon" onClick={handleNextMonth} data-testid="button-next">
              <ChevronRight className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="w-full max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px] mx-auto px-4 py-6">
        {/* Day headers */}
        <div className="grid grid-cols-7 gap-2 mb-2">
          {Array.from({ length: 7 }, (_, index) => (
            <div key={index} className="text-center text-sm font-semibold text-muted-foreground py-2">
              {formatDisplayDate(addDays(startOfWeek(new Date()), index), "EEE")}
            </div>
          ))}
        </div>

        {/* Calendar days */}
        <div className="grid grid-cols-7 gap-2">
          {calendarDays.map((day, index) => {
            const dayNotes = getNotesForDate(day);
            const dayEvents = getEventsForDate(day);
            const isCurrentMonth = viewMode === "month" ? isSameMonth(day, currentDate) : true;
            const isTodayDate = isToday(day);

            return (
              <button
                key={index}
                onClick={() => handleDayClick(day)}
                className={`
                  min-h-24 p-2 border rounded-lg text-left transition-colors hover:bg-accent
                  ${!isCurrentMonth ? 'opacity-40' : ''}
                  ${isTodayDate ? 'border-primary border-2 bg-primary/5' : 'border-border'}
                `}
                data-testid={`day-cell-${format(day, 'yyyy-MM-dd')}`}
              >
                <div className="text-sm font-medium mb-1">
                  {format(day, 'd')}
                </div>
                
                {/* Events */}
                {dayEvents.map(event => (
                  <div
                    key={event.id}
                    className="text-xs p-1 mb-1 rounded bg-blue-500/20 text-blue-700 dark:text-blue-300 truncate flex items-center gap-1"
                    title={event.title}
                  >
                    <CalendarDays className="h-3 w-3 flex-shrink-0" />
                    <span className="truncate">{event.title}</span>
                  </div>
                ))}

                {/* Notes */}
                {dayNotes.map(note => (
                  <div
                    key={note.id}
                    className="text-xs p-1 mb-1 rounded bg-purple-500/20 text-purple-700 dark:text-purple-300 truncate flex items-center gap-1"
                    title={note.title}
                  >
                    {note.remindKliq && <Bell className="h-3 w-3 flex-shrink-0" />}
                    <span className="truncate">{note.title}</span>
                  </div>
                ))}
              </button>
            );
          })}
        </div>
      </div>

      {/* Day Detail Sheet */}
      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <CalendarIcon className="h-5 w-5" />
              {selectedDate && formatDisplayDate(selectedDate, "MMMM d, yyyy")}
            </SheetTitle>
          </SheetHeader>

          <div className="mt-6 space-y-4">
            <Button
              onClick={handleAddNote}
              className="w-full"
              data-testid="button-add-note"
            >
              <Plus className="h-4 w-4 mr-2" />
              {uiText("Add Note")}
            </Button>

            {/* Events for this day */}
            {selectedDate && getEventsForDate(selectedDate).length > 0 && (
              <div>
                <h3 className="font-semibold mb-2 flex items-center gap-2">
                  <CalendarDays className="h-4 w-4" />
                  {uiText("Events")}
                </h3>
                <div className="space-y-2">
                  {getEventsForDate(selectedDate).map(event => (
                    <div key={event.id} className="p-3 border rounded-lg bg-blue-500/10 border-blue-500/30">
                      <div className="font-medium">{event.title}</div>
                      {event.description && (
                        <p className="text-sm text-muted-foreground mt-1">{event.description}</p>
                      )}
                      <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                        <User className="h-3 w-3" />
                        {event.author.firstName} {event.author.lastName}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Notes for this day */}
            {selectedDate && getNotesForDate(selectedDate).length > 0 && (
              <div>
                <h3 className="font-semibold mb-2">{uiText("Notes")}</h3>
                <div className="space-y-2">
                  {getNotesForDate(selectedDate).map(note => (
                    <div key={note.id} className="p-3 border rounded-lg bg-purple-500/10 border-purple-500/30">
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="font-medium flex items-center gap-2">
                            {note.title}
                            {note.remindKliq && (
                              <Bell className="h-3 w-3 text-primary" />
                            )}
                          </div>
                          {note.description && (
                            <p className="text-sm text-muted-foreground mt-1">{note.description}</p>
                          )}
                          <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                            <User className="h-3 w-3" />
                            {note.author.firstName} {note.author.lastName}
                          </div>
                        </div>
                        <div className="flex gap-1 ml-2">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => {
                              setEditingNote(note);
                              setIsSheetOpen(false);
                              setIsAddDialogOpen(true);
                            }}
                            data-testid={`button-edit-${note.id}`}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            onClick={() => setNoteToDelete(note)}
                            disabled={deleteNoteMutation.isPending}
                            aria-label={uiText("Delete calendar note")}
                            data-testid={`button-delete-${note.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedDate && getNotesForDate(selectedDate).length === 0 && getEventsForDate(selectedDate).length === 0 && (
              <p className="text-center text-muted-foreground py-8">
                {uiText("No notes or events for this day")}
              </p>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Add/Edit Note Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="!bg-white !text-black border-gray-300">
          <DialogHeader>
            <DialogTitle className="!text-black">{editingNote ? uiText("Edit Note") : uiText("Add Note")}</DialogTitle>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="!text-black">{uiText("Title")}</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder={uiText("e.g., Sarah's surgery")} data-testid="input-title" className="!bg-white !text-black border-gray-300 placeholder:text-gray-500" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="!text-black">{uiText("Description (Optional)")}</FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        placeholder={uiText("Add any additional details...")}
                        rows={3}
                        data-testid="input-description"
                        className="!bg-white !text-black border-gray-300 placeholder:text-gray-500"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="noteDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="!text-black">{uiText("Date")}</FormLabel>
                    <FormControl>
                      <Input {...field} type="date" data-testid="input-date" className="!bg-white !text-black border-gray-300" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="remindKliq"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border border-gray-300 p-4 !bg-white">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base !text-black">{uiText("Remind Kliq")}</FormLabel>
                      <div className="text-sm !text-gray-600">
                        {uiText("Send a notification to all kliq members on this day")}
                      </div>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-remind-kliq"
                        className="data-[state=unchecked]:bg-gray-300 data-[state=unchecked]:border-gray-400"
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              <div className="flex gap-2 justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setIsAddDialogOpen(false);
                    setEditingNote(null);
                    form.reset();
                  }}
                  data-testid="button-cancel"
                  className="!bg-white !text-black border-gray-300 hover:!bg-gray-100"
                >
                  {uiText("Cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={createNoteMutation.isPending || updateNoteMutation.isPending}
                  data-testid="button-save"
                >
                  {editingNote ? uiText("Update") : uiText("Create")} {uiText("Note")}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
