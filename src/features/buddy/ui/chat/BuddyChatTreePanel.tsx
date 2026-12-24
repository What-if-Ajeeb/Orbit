import { ScrollView, View } from 'react-native';

import { getSpecies, type BuddyForm } from '@/engine/buddy/index';
import { buddyItemLabel } from '@/engine/buddy/labels';
import { AppText } from '@/shared/ui/AppText';
import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps } from './buddyChatTypes';

function requirementText(form: BuddyForm): string {
  const requirement = form.requirements;
  if (!requirement) return '';
  const parts: string[] = [];
  if (requirement.level) parts.push(`Lv.${requirement.level}`);
  if (requirement.bond) parts.push(`Bond ${requirement.bond}%`);
  if (requirement.tasksCompleted) parts.push(`${requirement.tasksCompleted} tasks`);
  if (requirement.items?.length) {
    parts.push(
      requirement.items
        .map((item) => `${buddyItemLabel(item.itemId)} ×${item.quantity}`)
        .join(', ')
    );
  }
  return parts.join(' · ');
}

function FormCard({
  speciesId,
  form,
  isRoot,
}: {
  speciesId: string;
  form: BuddyForm;
  isRoot?: boolean;
}) {
  const styles = useStyles(makeBuddyChatStyles);
  const requirement = requirementText(form);
  return (
    <View style={[styles.treeCard, isRoot && styles.treeCardRoot]}>
      <BuddyAvatar formId={form.id} interactive={false} size={56} speciesId={speciesId} />
      <AppText style={styles.treeName}>{form.name}</AppText>
      <AppText style={styles.treeMeta}>
        Stage {form.stage} · {form.rarity}
      </AppText>
      {requirement ? <AppText style={styles.treeReq}>{requirement}</AppText> : null}
    </View>
  );
}

export function BuddyChatTreePanel({ buddy }: BuddyChatPanelProps) {
  const styles = useStyles(makeBuddyChatStyles);
  const species = getSpecies(buddy.speciesId);
  if (!species) {
    return (
      <View style={[styles.empty, styles.panelBody]} testID="buddy-chat-panel-tree">
        <AppText style={styles.emptyText}>Species not found.</AppText>
      </View>
    );
  }

  const base = species.forms.find((form) => form.isDefault) ?? species.forms[0];
  const others = species.forms.filter((form) => form.id !== base.id);

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-tree"
    >
      <AppText style={[styles.body, styles.textCenter]}>{species.description}</AppText>
      <View style={styles.treeRow}>
        <FormCard form={base} isRoot speciesId={species.id} />
      </View>
      {others.length > 0 ? (
        <>
          <View style={styles.treeConnector} />
          <View style={styles.treeRow}>
            {others.map((form) => (
              <FormCard form={form} key={form.id} speciesId={species.id} />
            ))}
          </View>
        </>
      ) : null}
      <View style={styles.card}>
        <AppText style={styles.subSection}>How evolution works</AppText>
        <AppText style={styles.body}>
          Raise your Buddy’s level by completing tasks and chatting. Increase bond by interacting.
          When requirements are met, open the Evolve panel and choose a path.
        </AppText>
      </View>
    </ScrollView>
  );
}
