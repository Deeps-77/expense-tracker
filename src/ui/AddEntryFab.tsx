import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, typography } from '@/ui/theme';

/**
 * Floating `+` button that expands to let the user either add a single entry
 * or import a bank statement.
 */
export function AddEntryFab() {
  const [open, setOpen] = useState(false);

  const navigate = (path: '/add' | '/import-statement') => {
    setOpen(false);
    router.push(path);
  };

  return (
    <>
      {open ? (
        <Pressable
          accessibilityLabel="Close menu"
          onPress={() => setOpen(false)}
          style={styles.backdrop}
        />
      ) : null}

      <View style={styles.container} pointerEvents="box-none">
        {open ? (
          <View style={styles.menu}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Import statement"
              onPress={() => navigate('/import-statement')}
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.menuItemPressed,
              ]}>
              <Text style={styles.menuLabel}>Import statement</Text>
              <View style={styles.menuIcon}>
                <Ionicons
                  name="cloud-upload-outline"
                  size={20}
                  color={colors.primary}
                />
              </View>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add single entry"
              onPress={() => navigate('/add')}
              style={({ pressed }) => [
                styles.menuItem,
                pressed && styles.menuItemPressed,
              ]}>
              <Text style={styles.menuLabel}>Add entry</Text>
              <View style={styles.menuIcon}>
                <Ionicons
                  name="create-outline"
                  size={20}
                  color={colors.primary}
                />
              </View>
            </Pressable>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? 'Close add menu' : 'Add entry or import statement'}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((prev) => !prev)}
          style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}>
          <Ionicons
            name={open ? 'close' : 'add'}
            size={28}
            color={colors.white}
          />
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.25)',
  },
  container: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.lg,
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  menu: {
    alignItems: 'flex-end',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingVertical: spacing.xs,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 4,
  },
  menuItemPressed: {
    opacity: 0.85,
  },
  menuLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  menuIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    width: 58,
    height: 58,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  fabPressed: {
    transform: [{ scale: 0.96 }],
  },
});
