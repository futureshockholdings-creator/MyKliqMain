import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Crown, Check, X, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { BorderedAvatar } from "@/components/BorderedAvatar";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface MyBordersCardProps {
  myBordersData: any[];
  isLoading: boolean;
  isEquipping: boolean;
  onEquip: (borderId: string) => void;
  onUnequip: () => void;
  isDeleting: boolean;
  onDelete: (borderId: string) => Promise<void>;
}

export function MyBordersCard({ myBordersData, isLoading, isEquipping, onEquip, onUnequip, isDeleting, onDelete }: MyBordersCardProps) {
  useUiLanguage();
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  if (isLoading) {
    return (
      <Card className="bg-white/10 backdrop-blur-sm border-white/20">
        <CardHeader>
          <CardTitle className="text-white flex items-center gap-2">
            <Crown className="w-5 h-5" />
            {uiText("Loading Collection...")}
          </CardTitle>
        </CardHeader>
        <CardContent className="h-32 flex items-center justify-center">
          <div className="animate-pulse text-purple-300">{uiText("Loading your borders...")}</div>
        </CardContent>
      </Card>
    );
  }

  const equippedBorder = myBordersData.find((b: any) => b.isEquipped);

  return (
    <Card className="bg-white/10 backdrop-blur-sm border-white/20">
      <CardHeader>
        <CardTitle className="text-white flex items-center gap-2">
          <Crown className="w-5 h-5" />
          {uiText("My Border Collection")}
        </CardTitle>
        <CardDescription className="text-purple-200">
          {uiText("Equip borders to customize your profile appearance")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {myBordersData.length === 0 ? (
          <div className="text-center py-12">
            <Crown className="w-16 h-16 text-purple-400 mx-auto mb-4 opacity-50" />
            <p className="text-purple-200 text-lg font-medium">{uiText("No borders yet")}</p>
            <p className="text-purple-300 text-sm mt-2">
              {uiText("Earn borders by maintaining login streaks or purchase them from the marketplace!")}
            </p>
          </div>
        ) : (
          <>
            {equippedBorder && (
              <div className="p-4 bg-gradient-to-r from-purple-600/30 to-pink-600/30 rounded-lg border-2 border-purple-400">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <BorderedAvatar
                    src=""
                    fallback="★"
                    borderImageUrl={equippedBorder.border.imageUrl}
                    borderName={equippedBorder.border.name}
                    size="xl"
                  />
                  <div className="flex-1">
                    <Badge className="mb-2 bg-purple-600">{uiText("Currently Equipped")}</Badge>
                    <h3 className="text-white font-bold text-lg">{equippedBorder.border.name}</h3>
                    <p className="text-purple-200 text-sm">{equippedBorder.border.description}</p>
                  </div>
                  <Button
                    onClick={onUnequip}
                    disabled={isEquipping || isDeleting}
                    variant="destructive"
                    size="sm"
                    className="bg-red-600 hover:bg-red-700 w-full sm:w-auto"
                    data-testid="button-unequip-border"
                  >
                    <X className="w-4 h-4 mr-1" />
                    {uiText("Unequip")}
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
              {myBordersData.map((userBorder: any) => {
                const isEquipped = userBorder.isEquipped;
                return (
                  <div
                    key={userBorder.id}
                    className={`relative p-3 rounded-lg border-2 ${
                      userBorder.border.type === "purchasable" && userBorder.border.cost > 0 ? "pt-9" : ""
                    } ${
                      isEquipped 
                        ? "bg-purple-500/20 border-purple-400" 
                        : "bg-white/5 border-white/10"
                    }`}
                    data-testid={`my-border-${userBorder.id}`}
                  >
                    {userBorder.border.type === "purchasable" && userBorder.border.cost > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-0 top-0 text-white hover:bg-red-600 hover:text-white"
                        aria-label={uiText("Delete {{name}}", { name: userBorder.border.name })}
                        title={uiText("Delete border")}
                        disabled={isEquipping || isDeleting}
                        onClick={() => setDeleteTarget(userBorder)}
                        data-testid={`button-delete-border-${userBorder.borderId}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                    <div className="flex flex-col items-center text-center mb-2">
                      <div className="mb-2">
                        <BorderedAvatar
                          src=""
                          fallback="★"
                          borderImageUrl={userBorder.border.imageUrl}
                          borderName={userBorder.border.name}
                          size="lg"
                        />
                      </div>
                      <h3 className="text-white font-medium text-sm">{userBorder.border.name}</h3>
                      <p className="text-purple-300 text-xs">{userBorder.border.description}</p>
                      {userBorder.border.type === 'streak_reward' && (
                        <Badge variant="secondary" className="mt-1 text-xs">
                          {uiText("{{tier}}-day streak", { "tier": userBorder.border.tier })}</Badge>
                      )}
                    </div>

                    {isEquipped ? (
                      <Badge className="w-full bg-purple-600">
                        <Check className="w-4 h-4 mr-1" />
                        {uiText("Equipped")}
                      </Badge>
                    ) : (
                      <Button
                        onClick={() => onEquip(userBorder.borderId)}
                        disabled={isEquipping || isDeleting}
                        className="w-full bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700"
                        data-testid={`button-equip-${userBorder.id}`}
                      >
                        {isEquipping ? uiText("Equipping...") : uiText("Equip Border")}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => {
        if (!open && !isDeleting) setDeleteTarget(null);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{uiText("Delete border?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {uiText('Remove "{{name}}" from your collection? It will also be unequipped if currently in use. No Kliq Koins will be refunded. You will need to purchase it again to use it.', {
                name: deleteTarget?.border.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>{uiText("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700 text-white"
              disabled={isDeleting}
              onClick={async (event) => {
                event.preventDefault();
                if (!deleteTarget || isDeleting) return;
                try {
                  await onDelete(deleteTarget.borderId);
                  setDeleteTarget(null);
                } catch {
                  // Keep the confirmation open for retry; the mutation shows the error.
                }
              }}
            >
              {isDeleting ? uiText("Deleting...") : uiText("Delete border")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
