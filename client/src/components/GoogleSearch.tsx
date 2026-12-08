import { useState } from "react";
import { Search, ExternalLink, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export function GoogleSearch() {
  useUiLanguage();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const handleSearch = async () => {
    if (!query.trim()) return;
    
    setIsSearching(true);
    setHasSearched(true);
    
    try {
      // Build search links; this feature does not call an AI service.
      const searchResults: SearchResult[] = [
        {
          title: `"${query}" - Google Search`,
          url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
          snippet: `Search Google for "${query}" to find the most current and comprehensive information available on the web.`,
          source: "google.com"
        },
        {
          title: `${query} - Wikipedia`,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(query.replace(/\s+/g, '_'))}`,
          snippet: `Find detailed encyclopedia information about "${query}" on Wikipedia with citations and references.`,
          source: "wikipedia.org"
        },
        {
          title: `Latest News: ${query}`,
          url: `https://news.google.com/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US%3Aen`,
          snippet: `Get the latest breaking news and updates about "${query}" from trusted news sources worldwide.`,
          source: "news.google.com"
        },
        {
          title: `${query} - YouTube`,
          url: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
          snippet: `Watch videos, tutorials, and documentaries about "${query}" on YouTube.`,
          source: "youtube.com"
        },
        {
          title: `${query} - Reddit Discussions`,
          url: `https://www.reddit.com/search/?q=${encodeURIComponent(query)}`,
          snippet: `Join community discussions and see what people are saying about "${query}" on Reddit.`,
          source: "reddit.com"
        }
      ];
      
      // Add a small delay to make it feel more natural
      await new Promise(resolve => setTimeout(resolve, 800));
      
      setResults(searchResults);
    } catch (error) {
      console.error("Search error:", error);
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearch();
    }
  };

  return (
    <div className="mt-3 p-3 rounded-lg border" style={{ 
      background: 'var(--background)', 
      borderColor: 'var(--border)',
      boxShadow: '0 1px 3px rgba(0, 0, 0, 0.1)'
    }}>

      
      <div className="flex gap-2">
        <Input
          value={query}
          onChange={(e) => {
            const newValue = e.target.value;
            setQuery(newValue);
            // Clear results when input is empty
            if (!newValue.trim()) {
              setResults([]);
              setHasSearched(false);
            }
          }}
          onKeyPress={handleKeyPress}
          placeholder={uiText("KliqCheck - One Search, 5 Sources")}
          aria-label={uiText("KliqCheck - One Search, 5 Sources")}
          className="flex-1 bg-white text-black border-gray-300 placeholder:text-gray-500 text-sm h-8"
          style={{ backgroundColor: 'white', color: 'black' }}
          data-testid="input-google-search"
        />
        <Button
          onClick={handleSearch}
          disabled={!query.trim() || isSearching}
          size="sm"
          className="h-8 px-3 text-xs"
          style={{ 
            backgroundColor: 'var(--primary)', 
            color: 'var(--primary-foreground)',
            fontSize: '12px'
          }}
          data-testid="button-search"
        >
          {isSearching ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Search className="w-3 h-3" />
          )}
        </Button>
      </div>

      {isSearching && (
        <div className="mt-3 text-center py-4" style={{ color: 'var(--muted-foreground)' }}>
          <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1" />
          <div className="text-xs">{uiText("Searching...")}</div>
        </div>
      )}

      {!isSearching && hasSearched && results.length === 0 && (
        <div className="mt-3 text-center py-4 text-xs" style={{ color: 'var(--muted-foreground)' }}>
          {uiText("No results found. Try a different search term.")}
        </div>
      )}

      {results.length > 0 && (
        <div className="mt-3 space-y-2">
          {results.map((result, index) => (
            <div
              key={index}
              className="rounded-md p-2 transition-colors hover:opacity-80 border cursor-pointer"
              style={{ 
                borderColor: 'var(--border)',
                backgroundColor: 'var(--card)'
              }}
              onClick={() => window.open(result.url, '_blank')}
              data-testid={`search-result-${index}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <h3 className="font-medium text-xs leading-tight mb-1 truncate" style={{ color: 'var(--foreground)' }}>
                    {result.title}
                  </h3>
                  <p className="text-xs leading-tight mb-1 line-clamp-2" style={{ color: 'var(--muted-foreground)' }}>
                    {result.snippet}
                  </p>
                  <Badge variant="secondary" className="text-xs px-1 py-0 h-4">
                    {result.source}
                  </Badge>
                </div>
                <div className="shrink-0 flex items-center justify-center h-6 w-6">
                  <ExternalLink className="w-3 h-3" style={{ color: 'var(--muted-foreground)' }} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}


    </div>
  );
}