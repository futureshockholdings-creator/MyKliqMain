import React, { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Pencil, Plus, X } from "lucide-react";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatDisplayNumber, formatRelativeDate } from "@/i18n/formatting";
import { getPollAnswers, type PollAnswer } from "@shared/pollOptions";
import { mergeSavedPollEdit, type PollResult } from "@/lib/pollDataCache";

interface Poll {
  id: string;
  title: string;
  description: string | null;
  options: string[];
  optionDefinitions?: PollAnswer[] | null;
  expiresAt: string;
}

interface EditPollDialogProps {
  poll: Poll;
  trigger?: React.ReactNode;
}

export function EditPollDialog({ poll, trigger }: EditPollDialogProps) {
  useUiLanguage();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(poll.title);
  const [description, setDescription] = useState(poll.description || "");
  const [options, setOptions] = useState<string[]>(poll.options);
  const [optionIds, setOptionIds] = useState<(number | null)[]>([]);
  const [expectedAnswers, setExpectedAnswers] = useState("");
  const [extendDuration, setExtendDuration] = useState(false);
  const [duration, setDuration] = useState("24");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (open) {
      setTitle(poll.title);
      setDescription(poll.description || "");
      setOptions([...poll.options]);
      setOptionIds(getPollAnswers(poll).filter(answer => !answer.removed).map(answer => answer.id));
      setExpectedAnswers(JSON.stringify(getPollAnswers(poll)));
      setExtendDuration(false);
    }
  // Snapshot when opening; background result refreshes must not erase edits.
  }, [open, poll.id]);

  const updatePollMutation = useMutation({
    mutationFn: async (pollData: any) => {
      return apiRequest("PATCH", `/api/polls/${poll.id}`, pollData);
    },
    onSuccess: async (savedPoll) => {
      const affected = (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[0] === "/api/polls" || query.queryKey[0] === "/api/kliq-feed";
      await queryClient.cancelQueries({ predicate: affected });
      queryClient.setQueriesData({ predicate: affected }, old => mergeSavedPollEdit(old, savedPoll));
      queryClient.setQueryData<PollResult[]>(["/api/polls", poll.id, "results"], old => {
        if (!old) return old;
        const total = old.reduce((sum, result) => sum + result.votes, 0);
        return getPollAnswers(savedPoll).map(answer => {
          const votes = old.find(result => result.index === answer.id)?.votes ?? 0;
          return {
            option: answer.label, index: answer.id, removed: answer.removed, votes,
            percentage: total > 0 ? Math.round(votes / total * 1000) / 10 : 0,
          };
        }).filter(answer => !answer.removed || answer.votes > 0);
      });
      setOpen(false);
      try {
        const { enhancedCache } = await import("@/lib/enterprise/enhancedCache");
        await enhancedCache.removeByPattern("/api/polls");
        await enhancedCache.removeByPattern("/api/kliq-feed");
      } catch { /* The edit is saved even if local cache cleanup fails. */ }
      await queryClient.invalidateQueries({ queryKey: ["/api/polls"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/polls", "mine"] });
      await queryClient.refetchQueries({ queryKey: ["/api/kliq-feed"], type: 'active' });
      toast({
        title: "Poll updated!",
        description: "Your poll has been updated",
      });
    },
    onError: (error) => {
      console.error("Error updating poll:", error);
      toast({
        title: "Failed to update poll",
        description: (() => {
          try { return JSON.parse(error.message.slice(error.message.indexOf("{"))).message || "Please try again"; }
          catch { return "Please try again"; }
        })(),
        variant: "destructive",
      });
    },
  });

  const addOption = () => {
    if (options.length < 6) {
      setOptions([...options, ""]);
      setOptionIds([...optionIds, null]);
    }
  };

  const removeOption = (index: number) => {
    if (options.length > 2) {
      setOptions(options.filter((_, i) => i !== index));
      setOptionIds(optionIds.filter((_, i) => i !== index));
    }
  };

  const updateOption = (index: number, value: string) => {
    const newOptions = [...options];
    newOptions[index] = value;
    setOptions(newOptions);
  };

  const handleSubmit = () => {
    const validEntries = options.map((label, index) => ({ label: label.trim(), id: optionIds[index] ?? null }))
      .filter(option => option.label.length > 0);
    const validOptions = validEntries.map(option => option.label);
    
    if (!title.trim()) {
      toast({
        title: "Title required",
        description: "Please enter a poll title",
        variant: "destructive",
      });
      return;
    }

    if (validOptions.length < 2) {
      toast({
        title: "Options required",
        description: "Please provide at least 2 options",
        variant: "destructive",
      });
      return;
    }

    const updateData: any = {
      title: title.trim(),
      description: description.trim() || null,
      options: validOptions,
      optionIds: validEntries.map(option => option.id),
      expectedAnswers,
    };

    if (extendDuration) {
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + parseInt(duration));
      updateData.expiresAt = expiresAt.toISOString();
    }

    updatePollMutation.mutate(updateData);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger || (
          <Button 
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 text-gray-500 hover:text-blue-500 hover:bg-blue-50"
            data-testid={`button-edit-poll-${poll.id}`}
          >
            <Pencil className="h-4 w-4" />
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="!bg-white !text-black border-gray-300 max-w-md">
        <DialogHeader>
          <DialogTitle className="!text-black">{uiText("Edit Poll")}</DialogTitle>
          <DialogDescription className="!text-gray-600">
            {uiText("Update your poll question and options")}
            {" "}{uiText("Removed or replaced answers keep their existing votes in the results.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="title" className="!text-black">{uiText("Title")}</Label>
            <Input
              id="title"
              placeholder={uiText("What's your question?")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="!bg-white !text-black border-gray-300 placeholder:text-gray-500"
              data-testid="input-edit-poll-title"
            />
          </div>

          <div>
            <Label htmlFor="description" className="!text-black">
              {uiText("Description (optional)")}
            </Label>
            <Textarea
              id="description"
              placeholder={uiText("Add more context...")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="!bg-white !text-black border-gray-300 placeholder:text-gray-500 resize-none"
              rows={2}
              data-testid="input-edit-poll-description"
            />
          </div>

          <div>
            <Label className="!text-black">{uiText("Options")}</Label>
            <div className="space-y-2 mt-2">
              {options.map((option, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    placeholder={uiText("Option {{count}}", { count: formatDisplayNumber(index + 1) })}
                    value={option}
                    onChange={(e) => updateOption(index, e.target.value)}
                    className="!bg-white !text-black border-gray-300 placeholder:text-gray-500"
                    data-testid={`input-edit-poll-option-${index}`}
                  />
                  {options.length > 2 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeOption(index)}
                      className="text-red-500 hover:text-red-700 hover:bg-red-50"
                      data-testid={`button-remove-edit-option-${index}`}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
              {options.length < 6 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={addOption}
                  className="w-full !bg-white !text-black border-gray-300"
                  data-testid="button-add-edit-option"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  {uiText("Add Option")}
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-sm text-gray-600">
              <span className="font-medium">{uiText("Current expiry:")}</span>{" "}
              {new Date(poll.expiresAt) > new Date()
                ? uiText("Expires in {{time}}", { time: formatRelativeDate(poll.expiresAt, { addSuffix: false }) })
                : uiText("Expired")
              }
            </div>
            <div className="flex items-center gap-3">
              <Switch
                checked={extendDuration}
                onCheckedChange={setExtendDuration}
                id="extend-duration"
              />
              <Label htmlFor="extend-duration" className="!text-black cursor-pointer">
                {uiText("Extend duration")}
              </Label>
            </div>
            {extendDuration && (
              <Select value={duration} onValueChange={setDuration}>
                <SelectTrigger className="!bg-white !text-black border-gray-300" data-testid="select-edit-poll-duration">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="!bg-white !text-black border-gray-300">
                  <SelectItem value="1" className="!text-black focus:!bg-gray-100 focus:!text-black">{uiText("1 hour from now")}</SelectItem>
                  <SelectItem value="6" className="!text-black focus:!bg-gray-100 focus:!text-black">{uiText("6 hours from now")}</SelectItem>
                  <SelectItem value="12" className="!text-black focus:!bg-gray-100 focus:!text-black">{uiText("12 hours from now")}</SelectItem>
                  <SelectItem value="24" className="!text-black focus:!bg-gray-100 focus:!text-black">{uiText("24 hours from now")}</SelectItem>
                  <SelectItem value="48" className="!text-black focus:!bg-gray-100 focus:!text-black">{uiText("2 days from now")}</SelectItem>
                  <SelectItem value="168" className="!text-black focus:!bg-gray-100 focus:!text-black">{uiText("1 week from now")}</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button
              variant="outline"
              onClick={() => setOpen(false)}
              className="!bg-white !text-black border-gray-300 hover:!bg-gray-100"
              data-testid="button-cancel-edit-poll"
            >
              {uiText("Cancel")}
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={updatePollMutation.isPending}
              className="bg-blue-600 hover:bg-blue-700 text-white"
              data-testid="button-submit-edit-poll"
            >
              {updatePollMutation.isPending ? uiText("Saving...") : uiText("Save Changes")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
