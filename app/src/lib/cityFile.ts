// The city list as a file next to the app: opened the first time someone searches, then kept until the app closes.
import { useCallback, useEffect, useState } from 'react';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { parseCities, type CityList } from './cities';

let open: Promise<CityList> | null = null;
export function openCities(): Promise<CityList> {
  open ??= (async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const asset = await Asset.fromModule(require('../../assets/map/cities.db')).downloadAsync();
    return parseCities(await new File(asset.localUri ?? asset.uri).text());
  })().catch((e) => { open = null; throw e; });
  return open;
}

export function useCities() {
  const [list, setList] = useState<CityList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => { setFailed(false); openCities().then(setList, () => setFailed(true)); }, []);
  useEffect(load, [load]);
  return { list, failed, retry: load };
}
